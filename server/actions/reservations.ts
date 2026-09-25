/* eslint-disable @typescript-eslint/no-explicit-any */
"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getCurrentHotel, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import {
  createReservationSchema,
  reservationGuestSchema,
  reservationStatusChangeSchema,
  updateReservationSchema,
} from "@/lib/validations/reservations";
import {
  actionError,
  actionErrorLogged,
  formString,
  safeRedirectPath,
} from "@/server/actions/helpers";
import { requireHotelPermission } from "@/lib/auth/require-permission";
import { appErrorMessage, isAppError, toSafeErrorMessage, type AppErrorCode } from "@/lib/app-errors";
import type { HotelPermission } from "@/lib/auth/permissions";
import { parseGuestName } from "@/lib/front-office/guest-name";
import { checkoutReservationTransaction, invoiceOutcomeMessage } from "@/lib/invoices/transactions";
import {
  collectNewGuestFields,
  readGuestRequirements,
  EMPTY_GUEST_REQUIREMENTS,
  type GuestRequirements,
} from "@/lib/front-office/guest-requirements";
import { readReservationRequirements } from "@/lib/front-office/reservation-defaults";
import { resolveBoardForPlan } from "@/lib/front-office/board-plan";
import { reopenErrorMessage } from "@/lib/front-office/reservation-reopen";
import {
  addPmsReservationGuest,
  createPmsReservation,
  pmsErrorMessage,
  removePmsReservationGuest,
  reopenPmsReservation,
  type ReopenAction,
  setPmsReservationPlacement,
  transitionPmsReservation,
  updatePmsReservation,
  type PmsGuestInput,
  type PmsResult,
} from "@/lib/reservations/transactions";

const path = "/reservations";

async function currentHotelId(errorPath = path) {
  const user = await requireUser();
  const hotel = await getCurrentHotel(user.id);
  if (!hotel) actionError(errorPath, "Create a hotel first.");
  return hotel.id;
}

/**
 * Assert the caller may perform `permission` on `hotelId`, converting a denial
 * into a safe redirect with a Turkish message (never raw DB text). Use this in
 * redirect-style form actions; the bulk actions handle denial inline instead.
 */
async function authorize(hotelId: string, permission: HotelPermission, errorPath = path) {
  try {
    return await requireHotelPermission(hotelId, permission);
  } catch (error) {
    if (isAppError(error)) actionError(errorPath, appErrorMessage(error.code));
    throw error;
  }
}

/** The least-privileged permission each reservation status transition needs. */
function permissionForStatus(status: string): HotelPermission {
  switch (status) {
    case "checked_in":
      return "reservation.check_in";
    case "checked_out":
      return "reservation.check_out";
    case "cancelled":
      return "reservation.cancel";
    case "no_show":
      return "reservation.no_show";
    default:
      return "reservation.change_status";
  }
}

async function readHotelSettings(hotelId: string): Promise<Record<string, unknown>> {
  const supabase = await createClient();
  const { data } = await supabase.from("hotels").select("settings").eq("id", hotelId).maybeSingle();
  return data?.settings && typeof data.settings === "object" && !Array.isArray(data.settings)
    ? (data.settings as Record<string, unknown>)
    : {};
}

// True when the hotel has at least one active row in a classification table.
// Errors count as "no definitions" so a half-rolled-out schema can never block
// reservation creation. Used only for the read-only required-field pre-check.
async function hasActiveDefinitions(
  table: "markets" | "segments" | "source_codes",
  hotelId: string,
): Promise<boolean> {
  const supabase = await createClient();
  const { data, error } = await (supabase.from(table as never) as any)
    .select("id")
    .eq("hotel_id", hotelId)
    .eq("is_active", true)
    .limit(1);
  return !error && Boolean(data?.length);
}

function values(formData: FormData) {
  return {
    id: formString(formData, "id"),
    room_id: formString(formData, "room_id"),
    primary_guest_id: formString(formData, "primary_guest_id"),
    status: formString(formData, "status"),
    check_in: formString(formData, "check_in"),
    check_out: formString(formData, "check_out"),
    adults: formString(formData, "adults") || "1",
    children: formString(formData, "children") || "0",
    notes: formString(formData, "notes"),
    board_type_id: formString(formData, "board_type_id"),
    rate_type_id: formString(formData, "rate_type_id"),
    rate_plan_id: formString(formData, "rate_plan_id"),
    agency_id: formString(formData, "agency_id"),
    market_id: formString(formData, "market_id"),
    segment_id: formString(formData, "segment_id"),
    source_id: formString(formData, "source_id"),
    reservation_type: formString(formData, "reservation_type") || "overnight",
  };
}

function updateValues(formData: FormData) {
  return {
    id: formString(formData, "id"),
    room_id: formString(formData, "room_id"),
    primary_guest_id: formString(formData, "primary_guest_id"),
    check_in: formString(formData, "check_in"),
    check_out: formString(formData, "check_out"),
    adults: formString(formData, "adults") || "1",
    children: formString(formData, "children") || "0",
    notes: formString(formData, "notes"),
    board_type_id: formString(formData, "board_type_id"),
    rate_type_id: formString(formData, "rate_type_id"),
    rate_plan_id: formString(formData, "rate_plan_id"),
    agency_id: formString(formData, "agency_id"),
    market_id: formString(formData, "market_id"),
    segment_id: formString(formData, "segment_id"),
    source_id: formString(formData, "source_id"),
    reservation_type: formString(formData, "reservation_type") || "overnight",
  };
}

function revalidateFrontOffice() {
  revalidatePath(path);
  revalidatePath("/reception");
  revalidatePath("/dashboard");
  revalidatePath("/room-rack");
  revalidatePath("/guests");
  revalidatePath("/housekeeping");
}

/**
 * Resolve the primary guest from the form into a shape the transaction RPC
 * consumes: either an explicit existing id, or the fields for a find-or-create
 * INSIDE the transaction. The hotel's required-guest-field rules are enforced
 * here (read-only pre-validation); the guest itself is never created outside the
 * reservation transaction.
 */
function resolvePrimaryGuestInput(
  formData: FormData,
  req: GuestRequirements,
): { primaryGuestId: string | null; guest: PmsGuestInput | null } | { error: string } {
  const explicit = formString(formData, "primary_guest_id");
  if (explicit) return { primaryGuestId: explicit, guest: null };
  const collected = collectNewGuestFields((key) => formString(formData, key), req);
  if ("error" in collected) return { error: collected.error };
  const parsed = parseGuestName(formString(formData, "guest_full_name"));
  const first = (formString(formData, "guest_first_name") || parsed.firstName).trim();
  const last = (formString(formData, "guest_last_name") || parsed.lastName).trim();
  if (!first && !last) return { error: "Enter a guest name or pick an existing guest." };
  return {
    primaryGuestId: null,
    guest: { first_name: first, last_name: last, ...collected.fields },
  };
}

/** Turn a failed transaction outcome into the user-facing redirect. Never falls
 *  back to a direct table write — the aggregate is only ever touched by the RPC. */
/**
 * Align the board with the chosen rate plan (see lib/front-office/board-plan):
 * empty board → the plan's board; a different board → a clear error instead
 * of silently pricing the wrong package. Missing column / table → no check.
 */
async function alignBoardWithPlan<T extends { board_type_id?: string | null; rate_plan_id?: string | null }>(
  hotelId: string,
  p: T,
  back: string,
): Promise<T> {
  if (!p.rate_plan_id) return p;
  const supabase = await createClient();
  const { data: plan, error } = await (supabase.from("rate_plans" as never) as any)
    .select("board_type_id, code, name")
    .eq("hotel_id", hotelId)
    .eq("id", p.rate_plan_id)
    .maybeSingle();
  if (error || !plan) return p;
  const resolved = resolveBoardForPlan(p.board_type_id, plan.board_type_id);
  if (resolved.ok) return { ...p, board_type_id: resolved.boardTypeId };
  const { data: boards } = await (supabase.from("board_types" as never) as any)
    .select("id, code, name")
    .eq("hotel_id", hotelId)
    .in("id", [resolved.boardTypeId, resolved.planBoardTypeId]);
  const label = (id: string) => {
    const b = ((boards ?? []) as { id: string; code?: string | null; name: string }[]).find((x) => x.id === id);
    return b ? [b.code, b.name].filter(Boolean).join(" · ") : "?";
  };
  const planLabel = [plan.code, plan.name].filter(Boolean).join(" · ");
  actionError(
    back,
    `Rate code "${planLabel}" is priced for board "${label(resolved.planBoardTypeId)}", but the reservation has board "${label(resolved.boardTypeId)}". Choose a matching board or rate code.`,
  );
}

async function failReservation(
  errorPath: string,
  outcome: PmsResult<unknown> & { ok: false },
  context: string,
): Promise<never> {
  await actionErrorLogged(errorPath, pmsErrorMessage(outcome.code, outcome.detail), context);
  throw new Error(pmsErrorMessage(outcome.code, outcome.detail));
}

export async function createReservation(formData: FormData) {
  const origin = safeRedirectPath(formString(formData, "redirect_to"), path);
  const hotelId = await currentHotelId(origin);
  await authorize(hotelId, "reservation.create", origin);
  const settings = await readHotelSettings(hotelId);
  const rawValues = values(formData);
  if (!rawValues.status) {
    rawValues.status = settings.default_reservation_status === "inquiry" ? "inquiry" : "confirmed";
  }
  const resolved = resolvePrimaryGuestInput(formData, readGuestRequirements(settings));
  if ("error" in resolved) {
    await actionErrorLogged(origin, resolved.error, "Create reservation guest");
    throw new Error(resolved.error);
  }
  const parsed = createReservationSchema.safeParse({
    ...rawValues,
    primary_guest_id: resolved.primaryGuestId ?? "",
  });
  if (!parsed.success) {
    await actionErrorLogged(
      origin,
      parsed.error.issues[0]?.message ?? "Invalid reservation data.",
      "Create reservation validation",
    );
    throw new Error("Invalid reservation data.");
  }
  const p = parsed.data;
  // Required classification (Settings → Reservation → Required) only blocks when
  // the hotel actually has active definitions to pick from. Read-only pre-check.
  const requirements = readReservationRequirements(settings);
  if (requirements.market && !p.market_id && (await hasActiveDefinitions("markets", hotelId)))
    await actionErrorLogged(origin, "Market is required for a reservation.", "Create reservation requirement");
  if (requirements.segment && !p.segment_id && (await hasActiveDefinitions("segments", hotelId)))
    await actionErrorLogged(origin, "Segment is required for a reservation.", "Create reservation requirement");
  if (requirements.source && !p.source_id && (await hasActiveDefinitions("source_codes", hotelId)))
    await actionErrorLogged(origin, "Source is required for a reservation.", "Create reservation requirement");

  const aligned = await alignBoardWithPlan(hotelId, p, origin);
  const supabase = await createClient();
  const outcome = await createPmsReservation(supabase, {
    hotelId,
    roomId: p.room_id,
    status: p.status,
    checkIn: p.check_in,
    checkOut: p.check_out,
    adults: p.adults,
    children: p.children,
    notes: p.notes,
    reservationType: p.reservation_type,
    boardTypeId: aligned.board_type_id,
    rateTypeId: p.rate_type_id,
    agencyId: p.agency_id,
    marketId: p.market_id,
    segmentId: p.segment_id,
    sourceId: p.source_id,
    ratePlanId: p.rate_plan_id,
    primaryGuestId: resolved.primaryGuestId,
    guest: resolved.guest,
    additionalGuests: [],
  });
  if (!outcome.ok) await failReservation(origin, outcome, "Create reservation");
  revalidateFrontOffice();
  redirect(origin);
}

export async function updateReservation(formData: FormData) {
  // Back to where the edit started (the open reservation), not the bare list.
  const back = safeRedirectPath(formString(formData, "redirect_to"), path);
  const hotelId = await currentHotelId(back);
  await authorize(hotelId, "reservation.edit", back);
  const resolved = resolvePrimaryGuestInput(formData, EMPTY_GUEST_REQUIREMENTS);
  if ("error" in resolved) {
    await actionErrorLogged(back, resolved.error, "Update reservation guest");
    throw new Error(resolved.error);
  }
  const parsed = updateReservationSchema.safeParse({
    ...updateValues(formData),
    primary_guest_id: resolved.primaryGuestId ?? "",
  });
  if (!parsed.success) {
    await actionErrorLogged(
      back,
      parsed.error.issues[0]?.message ?? "Invalid reservation data.",
      "Update reservation validation",
    );
    throw new Error("Invalid reservation data.");
  }
  const p = parsed.data;
  const aligned = await alignBoardWithPlan(hotelId, p, back);
  const supabase = await createClient();
  const outcome = await updatePmsReservation(supabase, {
    hotelId,
    reservationId: p.id,
    roomId: p.room_id,
    checkIn: p.check_in,
    checkOut: p.check_out,
    adults: p.adults,
    children: p.children,
    notes: p.notes,
    reservationType: p.reservation_type,
    boardTypeId: aligned.board_type_id,
    rateTypeId: p.rate_type_id,
    agencyId: p.agency_id,
    marketId: p.market_id,
    segmentId: p.segment_id,
    sourceId: p.source_id,
    ratePlanId: p.rate_plan_id,
    primaryGuestId: resolved.primaryGuestId,
    guest: resolved.guest,
  });
  if (!outcome.ok) await failReservation(back, outcome, "Update reservation");
  revalidateFrontOffice();
  redirect(back);
}

/**
 * Erroneous-record hard delete. This is NOT ordinary disposition (use cancel /
 * no-show / checkout for that). It is gated three ways:
 *   1. role — only owner/manager hold `reservation.hard_delete`;
 *   2. eligibility — the `delete_pristine_reservation` RPC re-checks, inside one
 *      transaction, that the reservation was never consumed and has no stay,
 *      financial or statutory history, and refuses with a typed reason otherwise;
 *   3. audit — the RPC appends an audit row on success.
 * The old direct cascade delete (which destroyed folio/history) is gone.
 */
export async function deleteReservation(formData: FormData) {
  const hotelId = await currentHotelId();
  await authorize(hotelId, "reservation.hard_delete");
  const id = formString(formData, "id");
  const parsed = updateReservationSchema.pick({ id: true }).safeParse({ id });
  if (!parsed.success) actionError(path, "Invalid reservation id.");
  // The exact typed confirmation ('SIL <first8>') comes from the client dialog —
  // NEVER a server-injected default. The RPC re-validates it.
  const confirmation = formString(formData, "confirmation");
  const supabase = await createClient();
  const { error } = await (supabase as any).rpc("delete_pristine_reservation", {
    p_hotel_id: hotelId,
    p_reservation_id: parsed.data.id,
    p_confirmation: confirmation,
  });
  if (error) {
    const code = mapDeleteError(error);
    await actionErrorLogged(path, appErrorMessage(code), "Delete pristine reservation");
  }
  revalidateFrontOffice();
}

// Map the pristine-delete RPC's raised markers to safe typed codes. Missing RPC
// (production not yet migrated) fails closed as migration_unavailable.
function mapDeleteError(error: { code?: string; message?: string }): AppErrorCode {
  const raw = error?.message ?? "";
  if (error?.code === "42883" || error?.code === "PGRST202" || /does not exist|schema cache|could not find the function/i.test(raw))
    return "migration_unavailable";
  if (/invalid_delete_confirmation/i.test(raw)) return "invalid_delete_confirmation";
  if (/reservation_has_pos_history/i.test(raw)) return "reservation_has_pos_history";
  if (/reservation_has_statutory_history/i.test(raw)) return "reservation_has_statutory_history";
  if (/reservation_has_financial_history/i.test(raw)) return "reservation_has_financial_history";
  if (/reservation_has_stay_history/i.test(raw)) return "reservation_has_stay_history";
  if (/reservation_not_pristine/i.test(raw)) return "reservation_not_pristine";
  if (error?.code === "42501" || /permission_denied|role_not_allowed/i.test(raw)) return "permission_denied";
  return "reservation_not_pristine";
}

export async function changeReservationStatus(formData: FormData) {
  const hotelId = await currentHotelId();
  const returnTo = safeRedirectPath(formString(formData, "return_to"), path);
  const parsed = reservationStatusChangeSchema.safeParse({
    id: formString(formData, "id"),
    status: formString(formData, "status"),
  });
  if (!parsed.success) actionError(returnTo, "Invalid status change.");
  const supabase = await createClient();

  // Checkout runs through the balance-gated wrapper so an open folio balance
  // blocks departure in the SAME transaction that performs the checkout. The
  // authorization depends on whether the balance is being overridden:
  //   - normal (zero-balance) checkout → reservation.check_out (front office);
  //   - positive-balance override → checkout.override_balance (owner/manager/
  //     accounting) AND a non-empty reason.
  // The generic path can no longer silently set allow_balance_due=true without
  // the override permission + reason.
  if (parsed.data.status === "checked_out") {
    const allowBalanceDue = formString(formData, "allow_balance_due") === "true";
    let overrideReason: string | null = null;
    if (allowBalanceDue) {
      await authorize(hotelId, "checkout.override_balance", returnTo);
      overrideReason = formString(formData, "override_reason").trim() || null;
      if (!overrideReason)
        await actionErrorLogged(returnTo, appErrorMessage("checkout_override_reason_required"), "Checkout override");
    } else {
      await authorize(hotelId, "reservation.check_out", returnTo);
    }
    const outcome = await checkoutReservationTransaction(supabase, {
      hotelId,
      reservationId: parsed.data.id,
      allowBalanceDue,
      overrideReason,
    });
    if (outcome.kind !== "ok") {
      const message =
        outcome.kind === "migration_unavailable"
          ? appErrorMessage("migration_unavailable")
          : invoiceOutcomeMessage(outcome);
      await actionErrorLogged(returnTo, message, "Checkout reservation");
    }
    revalidateFrontOffice();
    return;
  }

  // Least-privileged gate for the remaining transitions (check-in, cancel,
  // no-show, confirm). The database still enforces valid-transition + reason
  // rules underneath — this only stops an unauthorized role.
  await authorize(hotelId, permissionForStatus(parsed.data.status), returnTo);

  const isCancellation = parsed.data.status === "cancelled" || parsed.data.status === "no_show";
  const outcome = await transitionPmsReservation(supabase, {
    hotelId,
    reservationId: parsed.data.id,
    targetStatus: parsed.data.status,
    cancelReasonId: isCancellation ? formString(formData, "cancel_reason_id") || null : null,
    cancelNote: isCancellation ? formString(formData, "cancel_note").trim() || null : null,
  });
  if (!outcome.ok) await failReservation(returnTo, outcome, "Change reservation status");
  revalidateFrontOffice();
}

const REOPEN_PERMISSION: Record<ReopenAction, HotelPermission> = {
  reinstate: "reservation.reinstate",
  undo_check_in: "reservation.undo_check_in",
  undo_check_out: "reservation.undo_check_out",
};

/**
 * Lifecycle corrections (reinstate / undo check-in / undo check-out). Returns a
 * typed result for the shared status dialog instead of redirecting; the RPC
 * enforces every rule and writes the audit row with the operator's reason.
 */
export async function reopenReservation(input: {
  id: string;
  action: ReopenAction;
  reason: string;
}): Promise<{ ok: true; roomReleased: boolean } | { ok: false; error: string }> {
  const action = input.action;
  if (!(action in REOPEN_PERMISSION)) return { ok: false, error: reopenErrorMessage("error") };
  const reason = (input.reason ?? "").trim();
  if (!reason) return { ok: false, error: reopenErrorMessage("reopen_reason_required") };
  const user = await requireUser();
  const hotel = await getCurrentHotel(user.id);
  if (!hotel) return { ok: false, error: reopenErrorMessage("not_found") };
  try {
    await requireHotelPermission(hotel.id, REOPEN_PERMISSION[action]);
  } catch (error) {
    if (isAppError(error)) return { ok: false, error: reopenErrorMessage("permission_denied") };
    throw error;
  }
  const supabase = await createClient();
  const outcome = await reopenPmsReservation(supabase, {
    hotelId: hotel.id,
    reservationId: input.id,
    action,
    reason: reason.slice(0, 500),
  });
  if (!outcome.ok) return { ok: false, error: reopenErrorMessage(outcome.code, outcome.detail) };
  revalidateFrontOffice();
  return { ok: true, roomReleased: outcome.data.roomReleased };
}

export async function addReservationGuest(formData: FormData) {
  const hotelId = await currentHotelId();
  await authorize(hotelId, "reservation.edit");
  const parsed = reservationGuestSchema.safeParse({
    reservation_id: formString(formData, "reservation_id"),
    guest_id: formString(formData, "guest_id"),
  });
  if (!parsed.success) actionError(path, "Invalid reservation guest.");
  const supabase = await createClient();
  const outcome = await addPmsReservationGuest(supabase, {
    hotelId,
    reservationId: parsed.data.reservation_id,
    guestId: parsed.data.guest_id,
  });
  if (!outcome.ok) await failReservation(path, outcome, "Add reservation guest");
  revalidateFrontOffice();
}

export async function removeReservationGuest(formData: FormData) {
  const hotelId = await currentHotelId();
  await authorize(hotelId, "reservation.edit");
  const parsed = reservationGuestSchema.safeParse({
    reservation_id: formString(formData, "reservation_id"),
    guest_id: formString(formData, "guest_id"),
  });
  if (!parsed.success) actionError(path, "Invalid reservation guest.");
  const supabase = await createClient();
  const outcome = await removePmsReservationGuest(supabase, {
    hotelId,
    reservationId: parsed.data.reservation_id,
    guestId: parsed.data.guest_id,
  });
  if (!outcome.ok) await failReservation(path, outcome, "Remove reservation guest");
  revalidateFrontOffice();
}

export async function assignReservationRoom(formData: FormData) {
  const hotelId = await currentHotelId();
  const id = formString(formData, "id");
  const roomId = formString(formData, "room_id");
  const returnTo = safeRedirectPath(formString(formData, "return_to"), path);
  await authorize(hotelId, "room.assign", returnTo);
  const parsed = updateReservationSchema
    .pick({ id: true, room_id: true })
    .safeParse({ id, room_id: roomId });
  if (!parsed.success || !parsed.data.room_id)
    actionError(returnTo, "Select an available room.");
  const supabase = await createClient();
  const outcome = await setPmsReservationPlacement(supabase, {
    hotelId,
    reservationId: parsed.data.id,
    roomId: parsed.data.room_id,
    checkIn: null,
    checkOut: null,
    auto: false,
  });
  if (!outcome.ok) await failReservation(returnTo, outcome, "Assign reservation room");
  revalidateFrontOffice();
  redirect(returnTo);
}

export async function assignRoomAuto(formData: FormData) {
  const hotelId = await currentHotelId();
  await authorize(hotelId, "room.assign");
  const id = formString(formData, "id");
  if (!id) actionError(path, "Reservation not found.");
  const supabase = await createClient();
  const outcome = await setPmsReservationPlacement(supabase, {
    hotelId,
    reservationId: id,
    roomId: null,
    checkIn: null,
    checkOut: null,
    auto: true,
  });
  if (!outcome.ok) {
    if (outcome.code === "room_unavailable")
      await actionErrorLogged(path, "No available rooms for these dates.", "Auto assign room");
    await failReservation(path, outcome, "Auto assign room");
  }
  revalidateFrontOffice();
}

export async function clearRoomAssignment(formData: FormData) {
  const hotelId = await currentHotelId();
  await authorize(hotelId, "room.unassign");
  const id = formString(formData, "id");
  if (!id) actionError(path, "Reservation not found.");
  const supabase = await createClient();
  const outcome = await setPmsReservationPlacement(supabase, {
    hotelId,
    reservationId: id,
    roomId: null,
    checkIn: null,
    checkOut: null,
    auto: false,
  });
  if (!outcome.ok) await failReservation(path, outcome, "Clear room assignment");
  revalidateFrontOffice();
}

export async function moveReservationDates(formData: FormData) {
  const back = safeRedirectPath(formString(formData, "redirect_to"), path);
  const hotelId = await currentHotelId(back);
  await authorize(hotelId, "reservation.edit", back);
  const id = formString(formData, "id");
  const check_in = formString(formData, "check_in");
  const check_out = formString(formData, "check_out");
  if (!id) actionError(back, "Reservation not found.");
  if (!check_in || !check_out)
    actionError(back, "Check-in and check-out dates are required.");
  if (check_in >= check_out)
    actionError(back, "Check-out must be after check-in.");
  const supabase = await createClient();
  // Keep the current room, only change the dates. Fetch the current room so the
  // placement RPC does not interpret a null room as "clear".
  const { data: reservation, error } = await supabase
    .from("reservations")
    .select("room_id")
    .eq("id", id)
    .eq("hotel_id", hotelId)
    .maybeSingle();
  if (error) actionError(back, error.message);
  if (!reservation) actionError(back, "Reservation not found.");
  const outcome = await setPmsReservationPlacement(supabase, {
    hotelId,
    reservationId: id,
    roomId: reservation.room_id,
    checkIn: check_in,
    checkOut: check_out,
    auto: false,
  });
  if (!outcome.ok) await failReservation(back, outcome, "Move reservation dates");
  revalidateFrontOffice();
  redirect(back);
}

export async function lockFolio(formData: FormData) {
  await setFolioLocked(formData, true);
}

export async function unlockFolio(formData: FormData) {
  await setFolioLocked(formData, false);
}

async function setFolioLocked(formData: FormData, folioLocked: boolean) {
  const hotelId = await currentHotelId();
  const id = formString(formData, "id");
  const returnTo = safeRedirectPath(
    formString(formData, "return_to"),
    `${path}?selected=${id}&tab=folio`,
  );
  // Unlock is the more sensitive half — it uses folio.unlock, lock uses folio.lock.
  await authorize(hotelId, folioLocked ? "folio.lock" : "folio.unlock", returnTo);
  if (!id) actionError(returnTo, "Reservation not found.");
  const supabase = await createClient();
  // Folio-lock is a lifecycle column; it flows through the hardened RPC (the DB
  // trigger forbids a direct authenticated update of folio_locked).
  const { error } = await (supabase as any).rpc("set_reservation_folio_lock", {
    p_hotel_id: hotelId,
    p_reservation_id: id,
    p_locked: folioLocked,
  });
  if (error) actionError(returnTo, toSafeErrorMessage(new Error(error.message ?? "")));
  revalidateFrontOffice();
  redirect(returnTo);
}

/**
 * Bulk check-in: run the atomic check-in transition for every selected confirmed
 * reservation that already has a room. Reservations without a room or in a
 * non-confirmed status are skipped. Each row is its own transaction, so a
 * failure on one never leaves another half-checked-in.
 */
export async function bulkCheckInReservations(
  ids: string[],
): Promise<{ ok: boolean; count: number; skipped: number; error?: string }> {
  try {
    const hotelId = await currentHotelId();
    await requireHotelPermission(hotelId, "reservation.check_in");
    const supabase = await createClient();
    const unique = Array.from(new Set(ids.filter(Boolean)));
    if (!unique.length) return { ok: true, count: 0, skipped: 0 };
    const { data: rows, error } = await supabase
      .from("reservations")
      .select("id, room_id, status")
      .eq("hotel_id", hotelId)
      .in("id", unique);
    if (error) return { ok: false, count: 0, skipped: 0, error: error.message };
    let count = 0;
    let skipped = 0;
    for (const r of rows ?? []) {
      if (r.status !== "confirmed" || !r.room_id) {
        skipped += 1;
        continue;
      }
      const outcome = await transitionPmsReservation(supabase, {
        hotelId,
        reservationId: r.id,
        targetStatus: "checked_in",
        cancelReasonId: null,
        cancelNote: null,
      });
      if (outcome.ok) count += 1;
      else skipped += 1;
    }
    revalidateFrontOffice();
    return { ok: true, count, skipped };
  } catch (e) {
    return {
      ok: false,
      count: 0,
      skipped: 0,
      error: isAppError(e) ? appErrorMessage(e.code) : "Bulk check-in failed.",
    };
  }
}

/**
 * Bulk housekeeping: mark every room behind the selected reservations as clean.
 */
export async function bulkMarkRoomsCleanForReservations(
  ids: string[],
): Promise<{ ok: boolean; count: number; error?: string }> {
  try {
    const hotelId = await currentHotelId();
    await requireHotelPermission(hotelId, "room.update_housekeeping");
    const supabase = await createClient();
    const unique = Array.from(new Set(ids.filter(Boolean)));
    if (!unique.length) return { ok: true, count: 0 };
    const { data: rows, error } = await supabase
      .from("reservations")
      .select("room_id")
      .eq("hotel_id", hotelId)
      .in("id", unique);
    if (error) return { ok: false, count: 0, error: error.message };
    const roomIds = Array.from(
      new Set((rows ?? []).map((r) => r.room_id).filter(Boolean)),
    ) as string[];
    if (!roomIds.length) return { ok: true, count: 0 };
    // Housekeeping status flows through the atomic, column-safe batch RPC (a
    // direct rooms update is denied — it could edit number/category/capacity).
    // The batch is all-or-nothing: any foreign/unknown room rolls it all back.
    const { data: result, error: rpcErr } = await (supabase as any).rpc("set_rooms_housekeeping_status", {
      p_hotel_id: hotelId,
      p_room_ids: roomIds,
      p_status: "clean",
    });
    if (rpcErr) return { ok: false, count: 0, error: toSafeErrorMessage(new Error(rpcErr.message ?? "")) };
    revalidateFrontOffice();
    return { ok: true, count: Number((result as { updated?: number } | null)?.updated ?? roomIds.length) };
  } catch (e) {
    return {
      ok: false,
      count: 0,
      error: isAppError(e) ? appErrorMessage(e.code) : "Bulk housekeeping update failed.",
    };
  }
}
