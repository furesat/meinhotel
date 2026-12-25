/* eslint-disable @typescript-eslint/no-explicit-any */
"use server";

// Night audit (gün sonu) — closes one business date.
//
// Order of work, each step idempotent so an interrupted run can be resumed:
//   1. lock      – insert night_audits(hotel, date, 'running'); the unique key
//                  stops two receptionists closing the same day twice;
//   2. arrivals  – no-show / cancel expected arrivals (hotel setting);
//   3. postings  – post every due accommodation night through the hardened,
//                  idempotent post_reservation_accommodation_night RPC;
//   4. rooms     – day-end housekeeping sweep of occupied rooms (setting);
//   5. close     – store stats + results, mark 'completed' → the business date
//                  advances. Any failure leaves the row 'running' (day open).

import { revalidatePath } from "next/cache";
import { getCurrentHotel, requireUser } from "@/lib/auth";
import { requireHotelPermission } from "@/lib/auth/require-permission";
import { appErrorMessage, isAppError } from "@/lib/app-errors";
import { formatHotelDate } from "@/lib/dates/format";
import { getAppLanguage } from "@/lib/i18n";
import { formatMoneyCents } from "@/lib/invoices/money";
import { fillText, nightAuditStrings } from "@/lib/night-audit/i18n";
import { addDays } from "@/lib/calendar/date-range";
import { pmsErrorMessage, setPmsReservationPlacement, transitionPmsReservation } from "@/lib/reservations/transactions";
import { createClient } from "@/lib/supabase/server";
import { actionError, actionErrorLogged, actionNotice, formString } from "@/server/actions/helpers";
import { loadNightAuditContext, type NightAuditResults } from "@/server/night-audit/service";

const path = "/night-audit";

export async function runNightAudit(formData: FormData) {
  const user = await requireUser();
  const hotel = await getCurrentHotel(user.id);
  if (!hotel) actionError(path, "Create a hotel first.");
  const language = await getAppLanguage();
  const t = nightAuditStrings[language];
  try {
    await requireHotelPermission(hotel.id, "night_audit.run");
  } catch (error) {
    if (isAppError(error)) actionError(path, appErrorMessage(error.code));
    throw error;
  }

  const supabase = await createClient();
  const db = supabase as any;
  const context = await loadNightAuditContext(supabase, hotel);
  if (!context.available) actionError(path, t.unavailable);

  // The screen posts the date it previewed; a mismatch means another user
  // closed a day in between — never close a day the operator did not review.
  const expected = formString(formData, "business_date");
  if (expected !== context.businessDate) actionError(path, t.errors.stale);
  const { plan } = context;
  if (!plan.canRun || plan.issues.some((issue) => issue.kind === "missing_room_price" && !plan.extensions.some((stay) => stay.id === issue.reservationId))) actionError(path, t.errors.blocked);

  // 1) Lock (or resume a run that stopped half-way).
  let auditId = context.running?.id ?? null;
  if (!auditId) {
    const { data: inserted, error } = await db
      .from("night_audits")
      .insert({ hotel_id: hotel.id, business_date: plan.businessDate, status: "running", performed_by: user.id })
      .select("id")
      .single();
    if (error) {
      if (error.code === "23505") actionError(path, t.errors.alreadyClosed);
      await actionErrorLogged(path, t.errors.lock, "Night audit lock");
    }
    auditId = inserted.id as string;
  }

  const results: NightAuditResults = { noShows: 0, cancellations: 0, postedNights: 0, postedCents: 0, roomsMarked: 0, extendedStays: 0, rolledArrivals: 0, failures: [] };
  const nextDay = addDays(plan.businessDate, 1);
  const who = (r: { room_number?: string | null; guest_name?: string | null }) => `${r.room_number ?? "—"} ${r.guest_name ?? ""}`.trim();

  // 1b) Overdue in-house stays extended by one night (deExtendNotCheckedOutInhouse).
  for (const stay of plan.extensions) {
    const outcome = await setPmsReservationPlacement(supabase, {
      hotelId: hotel.id,
      reservationId: stay.id,
      roomId: stay.room_id,
      checkIn: null,
      checkOut: nextDay,
      auto: false,
    });
    if (outcome.ok) results.extendedStays = (results.extendedStays ?? 0) + 1;
    else results.failures.push(`${who(stay)}: ${pmsErrorMessage(outcome.code, outcome.detail)}`);
  }

  // 1c) Arrivals that did not show move to tomorrow (deUpdateNotCheckedInReservations).
  for (const arrival of plan.arrivalRolls) {
    const outcome = await setPmsReservationPlacement(supabase, {
      hotelId: hotel.id,
      reservationId: arrival.id,
      roomId: arrival.room_id,
      checkIn: nextDay,
      checkOut: null,
      auto: false,
    });
    if (outcome.ok) results.rolledArrivals = (results.rolledArrivals ?? 0) + 1;
    else results.failures.push(`${who(arrival)}: ${pmsErrorMessage(outcome.code, outcome.detail)}`);
  }

  // 2) Expected arrivals that never came.
  if (plan.arrivalAction !== "keep") {
    const target = plan.arrivalAction === "noShow" ? "no_show" : "cancelled";
    // Hotels that require a cancellation reason get their own typed reason
    // (no-show first, then cancellation) so the audit never trips that rule.
    const { data: reasons } = await db
      .from("reasons")
      .select("id, reason_type")
      .eq("hotel_id", hotel.id)
      .eq("is_active", true)
      .in("reason_type", ["no_show", "cancellation"]);
    const reasonId =
      (reasons ?? []).find((r: any) => r.reason_type === "no_show")?.id ??
      (reasons ?? []).find((r: any) => r.reason_type === "cancellation")?.id ??
      null;
    for (const reservation of plan.pendingArrivals) {
      const outcome = await transitionPmsReservation(supabase, {
        hotelId: hotel.id,
        reservationId: reservation.id,
        targetStatus: target,
        cancelReasonId: reasonId,
        cancelNote: `Night audit ${plan.businessDate}`,
      });
      if (outcome.ok) {
        if (target === "no_show") results.noShows += 1;
        else results.cancellations += 1;
      } else {
        results.failures.push(`${reservation.room_number ?? "—"} ${reservation.guest_name ?? ""}: ${pmsErrorMessage(outcome.code, outcome.detail)}`.trim());
      }
    }
  }

  // Extensions and arrival changes may have changed nightly prices.
  const refreshed = results.failures.length === 0 ? await loadNightAuditContext(supabase, hotel) : null;
  const readyPlan = refreshed?.available && refreshed.businessDate === plan.businessDate && refreshed.plan.canRun &&
    !refreshed.plan.issues.some((issue) => issue.kind === "missing_room_price") ? refreshed.plan : null;
  if (!readyPlan) results.failures.push(t.errors.blocked);

  // 3) Accommodation postings.
  for (const posting of readyPlan?.postings ?? []) {
    const { error } = await db.rpc("post_reservation_accommodation_night", {
      p_hotel_id: hotel.id,
      p_reservation_night_price_id: posting.nightPriceId,
      p_reason: `Night audit ${plan.businessDate}`,
    });
    if (error) {
      results.failures.push(`${posting.stayDate}: ${error.message ?? "posting failed"}`);
    } else {
      results.postedNights += 1;
      if (posting.currency === hotel.currency) results.postedCents += posting.amountCents;
    }
  }

  // 4) Day-end housekeeping sweep.
  if (readyPlan && readyPlan.roomsToMark.length && !results.failures.length) {
    const { data, error } = await db.rpc("set_rooms_housekeeping_status", {
      p_hotel_id: hotel.id,
      p_room_ids: readyPlan.roomsToMark,
      p_status: context.policy.occupiedRoomStatus,
    });
    if (error) results.failures.push(`housekeeping: ${error.message ?? "update failed"}`);
    else results.roomsMarked = Number((data as { updated?: number } | null)?.updated ?? readyPlan.roomsToMark.length);
  }

  const failed = results.failures.length > 0;
  const summary = {
    stats: readyPlan ? { ...readyPlan.stats, noShows: plan.stats.noShows, cancellations: plan.stats.cancellations } : plan.stats,
    results,
    warnings: plan.issues.filter((issue) => issue.severity === "warning").map((issue) => issue.kind),
  };
  const { error: closeError } = await db
    .from("night_audits")
    .update(failed ? { summary } : { summary, status: "completed", completed_at: new Date().toISOString() })
    .eq("hotel_id", hotel.id)
    .eq("id", auditId);

  for (const p of [path, "/dashboard", "/reception", "/reservations", "/housekeeping", "/room-rack", "/reports/manager"]) revalidatePath(p);

  if (failed || closeError) {
    const details = [...results.failures, ...(closeError ? [closeError.message ?? "close failed"] : [])].slice(0, 5).join(" · ");
    await actionErrorLogged(path, fillText(t.errors.partial, { details }), "Night audit");
  }
  actionNotice(
    path,
    fillText(t.notice, {
      date: formatHotelDate(plan.businessDate, language),
      posted: `${results.postedNights} (${formatMoneyCents(results.postedCents, hotel.currency)})`,
      noShows: results.noShows,
      cancels: results.cancellations,
      rooms: results.roomsMarked,
    }),
  );
}
