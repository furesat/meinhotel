/* eslint-disable @typescript-eslint/no-explicit-any */
"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getCurrentHotel, requireUser } from "@/lib/auth";
import { requireHotelPermission } from "@/lib/auth/require-permission";
import { createClient } from "@/lib/supabase/server";
import {
  actionError,
  actionNotice,
  formString,
  safeRedirectPath,
} from "@/server/actions/helpers";
import {
  classifyPostingError,
  reservationPostingMessage,
  reservationPostingSuccessMessage,
  summarizeFullStayResult,
  summarizeNightResult,
} from "@/lib/reservation-pricing/posting-messages";
import {
  buildReservationNightSnapshots,
  rateEngineNightToAutomaticInput,
  type ReservationPriceMode,
} from "@/lib/reservation-pricing/calculate";
import { calculateQuote } from "@/lib/rate-engine/calculateQuote";
import { displayToCents } from "@/lib/validations/folio";
import { deriveReservationChildAges } from "@/lib/reservation-pricing/child-ages";
import {
  commercialPricingMessage,
  isCommercialPricingError,
} from "@/lib/commercial-pricing/errors";
import { validatePricingNightsPayload } from "@/lib/commercial-pricing/validate-nights";
import { getAppLanguage } from "@/lib/i18n";

const path = "/reservations";

async function currentHotel(errorPath = path) {
  const user = await requireUser();
  const hotel = await getCurrentHotel(user.id);
  if (!hotel) actionError(errorPath, "Create a hotel first.");
  return hotel;
}

function modeFromForm(value: string): ReservationPriceMode {
  if (
    value === "automatic" ||
    value === "manual_nightly" ||
    value === "manual_total"
  )
    return value;
  actionError(path, "Invalid pricing mode.");
}

function parseRequiredCents(formData: FormData, name: string, label: string) {
  const raw = formString(formData, name);
  if (!raw.trim()) actionError(path, `${label} is required.`);
  const cents = displayToCents(raw);
  if (cents == null)
    actionError(path, `${label} must be a valid decimal amount.`);
  return cents;
}

async function loadAutomaticReservationQuote(
  supabase: Awaited<ReturnType<typeof createClient>>,
  hotelId: string,
  reservation: any,
  ratePlanId: string | null,
  errorPath: string,
) {
  if (!ratePlanId)
    actionError(errorPath, "Rate plan is required for automatic pricing.");
  const roomTypeId =
    reservation.rooms?.room_categories?.room_type_id ??
    reservation.room_type_id ??
    null;
  if (!roomTypeId)
    actionError(errorPath, "Room type is required for automatic pricing.");
  const db = supabase as any;
  const [
    { data: roomType, error: roomTypeError },
    { data: ratePlan, error: ratePlanError },
    { data: rateCalendar },
    { data: ageBands },
    { data: childRules },
    { data: occupancyRules },
    { data: promotionRules },
    { data: taxRules },
  ] = await Promise.all([
    db
      .from("room_types")
      .select("*")
      .eq("hotel_id", hotelId)
      .eq("id", roomTypeId)
      .maybeSingle(),
    db
      .from("rate_plans")
      .select("*")
      .eq("hotel_id", hotelId)
      .eq("id", ratePlanId)
      .maybeSingle(),
    db
      .from("rate_calendar")
      .select("*")
      .eq("hotel_id", hotelId)
      .eq("room_type_id", roomTypeId)
      .eq("rate_plan_id", ratePlanId)
      .gte("date", reservation.check_in)
      .lt("date", reservation.check_out)
      .order("priority", { ascending: false }),
    db
      .from("age_bands")
      .select("*")
      .eq("hotel_id", hotelId)
      .order("sort_order"),
    db
      .from("child_pricing_rules")
      .select("*")
      .eq("hotel_id", hotelId)
      .eq("rate_plan_id", ratePlanId)
      .eq("active", true),
    db
      .from("occupancy_pricing_rules")
      .select("*")
      .eq("hotel_id", hotelId)
      .eq("room_type_id", roomTypeId)
      .eq("rate_plan_id", ratePlanId)
      .eq("active", true),
    db
      .from("promotion_rules")
      .select("*")
      .eq("hotel_id", hotelId)
      .eq("active", true),
    db.from("tax_rules").select("*").eq("hotel_id", hotelId).eq("active", true),
  ]);
  if (roomTypeError || ratePlanError || !roomType || !ratePlan)
    actionError(errorPath, "Rate setup not found for automatic pricing.");

  // Build authoritative child inputs from occupant data — never `children: []`.
  // If any child's age cannot be determined, block automatic pricing with a
  // translated, actionable error instead of silently pricing zero children.
  const childCount = Number(reservation.children ?? 0);
  let children: { age: number }[] = [];
  if (childCount > 0) {
    const { data: occupants, error: occupantsError } = await db
      .from("stay_guests")
      .select("role, age_at_checkin, guests(date_of_birth)")
      .eq("hotel_id", hotelId)
      .eq("reservation_id", reservation.id)
      .neq("occupant_status", "REMOVED");
    if (occupantsError) {
      actionError(errorPath, commercialPricingMessage("data_source_error", await getAppLanguage()));
    }
    const derived = deriveReservationChildAges({
      childCount,
      checkIn: reservation.check_in,
      occupants: (occupants ?? []).map((o: any) => ({
        role: o.role,
        ageAtCheckin: o.age_at_checkin,
        dateOfBirth: o.guests?.date_of_birth ?? null,
      })),
      fallbackChildAge: null,
    });
    if (derived.countMismatch) {
      actionError(errorPath, commercialPricingMessage("child_count_mismatch", await getAppLanguage()));
    }
    if (derived.unknownCount > 0) {
      actionError(
        errorPath,
        commercialPricingMessage("child_ages_required", await getAppLanguage(), {
          missingChildAges: derived.unknownCount,
        }),
      );
    }
    children = derived.children;
  }

  const quote = calculateQuote({
    input: {
      hotelId,
      roomTypeId,
      ratePlanId,
      checkIn: reservation.check_in,
      checkOut: reservation.check_out,
      adults: reservation.adults ?? 1,
      children,
    },
    roomType,
    ratePlan,
    rateCalendar: rateCalendar ?? [],
    ageBands: ageBands ?? [],
    childPricingRules: childRules ?? [],
    occupancyPricingRules: occupancyRules ?? [],
    promotionRules: promotionRules ?? [],
    taxRules: taxRules ?? [],
  });
  if (!quote.available)
    actionError(
      errorPath,
      `Automatic pricing is unavailable: ${quote.restrictions.map((r) => r.code).join(", ")}`,
    );
  return {
    currency: quote.currency,
    automaticNights: quote.nights.map(rateEngineNightToAutomaticInput),
  };
}

function nightPayload(
  nights: ReturnType<typeof buildReservationNightSnapshots>,
) {
  return nights.map((night) => ({
    stay_date: night.stayDate,
    source: night.source,
    original_base_cents: night.originalBaseCents,
    manual_base_cents: night.manualBaseCents,
    discount_cents: night.discountCents,
    tax_cents: night.taxCents,
    final_cents: night.finalCents,
  }));
}

export async function saveReservationPricing(formData: FormData) {
  const returnTo = safeRedirectPath(formString(formData, "return_to"), path);
  const hotel = await currentHotel(returnTo);
  await requireHotelPermission(hotel.id, "reservation.pricing_edit");
  const reservationId = formString(formData, "reservation_id");
  const mode = modeFromForm(
    formString(formData, "price_mode") || "manual_nightly",
  );
  const status =
    formString(formData, "pricing_status") === "confirmed"
      ? "confirmed"
      : "draft";
  const ratePlanId = formString(formData, "rate_plan_id") || null;
  const reason = formString(formData, "reason") || null;
  if (mode !== "automatic")
    await requireHotelPermission(hotel.id, "reservation.pricing_override");
  const supabase = await createClient();
  const { data: reservation, error } = await supabase
    .from("reservations")
    .select(
      "id, check_in, check_out, adults, children, room_type_id, rooms(room_categories(room_type_id))",
    )
    .eq("hotel_id", hotel.id)
    .eq("id", reservationId)
    .maybeSingle();
  if (error) actionError(returnTo, error.message);
  if (!reservation) actionError(returnTo, "Reservation not found.");
  const automatic =
    mode === "automatic"
      ? await loadAutomaticReservationQuote(
          supabase,
          hotel.id,
          reservation,
          ratePlanId,
          returnTo,
        )
      : null;
  const manualNightly =
    mode === "manual_nightly"
      ? parseRequiredCents(
          formData,
          "manual_nightly_price",
          "Manual nightly price",
        )
      : null;
  const manualTotal =
    mode === "manual_total"
      ? parseRequiredCents(formData, "manual_total_price", "Manual total price")
      : null;
  if ((manualNightly === 0 || manualTotal === 0) && !reason)
    actionError(returnTo, "A zero-price manual override requires a reason.");
  const nights = buildReservationNightSnapshots({
    checkIn: reservation.check_in,
    checkOut: reservation.check_out,
    mode,
    automaticNights: automatic?.automaticNights,
    manualNightlyCents: manualNightly,
    manualTotalCents: manualTotal,
  });
  // Defense-in-depth: never hand the RPC a structurally invalid payload — reject
  // malformed shapes with a translated message instead of leaking a raw cast
  // error. The snapshot builder is server-authoritative, so this normally passes.
  let payload;
  try {
    payload = validatePricingNightsPayload(nightPayload(nights), {
      checkIn: reservation.check_in,
      checkOut: reservation.check_out,
    });
  } catch (err) {
    if (isCommercialPricingError(err)) {
      actionError(returnTo, commercialPricingMessage(err.code, await getAppLanguage(), err.detail));
    }
    throw err;
  }
  const { error: rpcError } = await (supabase as any).rpc(
    "save_reservation_pricing_snapshot",
    {
      p_hotel_id: hotel.id,
      p_reservation_id: reservationId,
      p_price_mode: mode,
      p_rate_plan_id: ratePlanId,
      p_currency: automatic?.currency ?? hotel.currency,
      p_pricing_status: status,
      p_nights: payload,
      p_reason: reason,
    },
  );
  if (rpcError) {
    // A half-deployed pricing schema or a locked folio has an actionable,
    // translated message; anything else keeps the database's own wording.
    const { code, detail } = classifyPostingError(rpcError, "night");
    actionError(
      returnTo,
      code === "pricing_schema_unavailable" || code === "folio_locked"
        ? reservationPostingMessage(code, await getAppLanguage(), detail)
        : rpcError.message,
    );
  }
  revalidatePath(path);
  redirect(returnTo);
}

/**
 * Posting is the step where the agreed price becomes money on the folio, so its
 * outcome must never be silent. Before this, a failed RPC (for example the
 * production database whose pricing migrations were never applied and whose
 * night-price trigger aborted every UPDATE with 42703) redirected exactly like a
 * success: the screen refreshed, no charge appeared and nothing explained why.
 * Both actions below now resolve every outcome to a typed TR/DE/EN banner.
 */
export async function postReservationNight(formData: FormData) {
  const returnTo = safeRedirectPath(formString(formData, "return_to"), path);
  const hotel = await currentHotel(returnTo);
  await requireHotelPermission(hotel.id, "reservation.pricing_edit");
  const nightId = formString(formData, "night_price_id");
  const reason = formString(formData, "reason") || "Post accommodation";
  const supabase = await createClient();
  const lang = await getAppLanguage();
  const db = supabase as any;
  // The night's own amount and currency: the RPC returns the folio entry, not the
  // money, and reading the row afterwards also reflects a zero-price night.
  const { data: night } = await db
    .from("reservation_night_prices")
    .select("final_cents, currency")
    .eq("hotel_id", hotel.id)
    .eq("id", nightId)
    .maybeSingle();
  const { data, error } = await db.rpc("post_reservation_accommodation_night", {
    p_hotel_id: hotel.id,
    p_reservation_night_price_id: nightId,
    p_reason: reason,
  });
  if (error) {
    const { code, detail } = classifyPostingError(error, "night");
    actionError(returnTo, reservationPostingMessage(code, lang, detail));
  }
  const summary = summarizeNightResult(
    data,
    Number(night?.final_cents ?? 0),
    night?.currency ?? hotel.currency,
  );
  revalidatePath(path);
  actionNotice(
    returnTo,
    summary.idempotentReplay
      ? reservationPostingMessage("already_posted", lang)
      : reservationPostingSuccessMessage(summary, lang),
  );
}

export async function postReservationFullStay(formData: FormData) {
  const returnTo = safeRedirectPath(formString(formData, "return_to"), path);
  const hotel = await currentHotel(returnTo);
  await requireHotelPermission(hotel.id, "reservation.pricing_edit");
  const reservationId = formString(formData, "reservation_id");
  const supabase = await createClient();
  const lang = await getAppLanguage();
  const db = supabase as any;
  const { data: pricing } = await db
    .from("reservation_pricing")
    .select("currency")
    .eq("hotel_id", hotel.id)
    .eq("reservation_id", reservationId)
    .maybeSingle();
  const { data, error } = await db.rpc("post_full_reservation_stay", {
    p_hotel_id: hotel.id,
    p_reservation_id: reservationId,
    p_reason: "Post full stay",
  });
  if (error) {
    const { code, detail } = classifyPostingError(error, "full_stay");
    actionError(returnTo, reservationPostingMessage(code, lang, detail));
  }
  const summary = summarizeFullStayResult(data, pricing?.currency ?? hotel.currency);
  revalidatePath(path);
  actionNotice(
    returnTo,
    summary.nightsPosted === 0 && summary.zeroPriceSkipped === 0
      ? reservationPostingMessage("already_posted", lang)
      : reservationPostingSuccessMessage(summary, lang),
  );
}
