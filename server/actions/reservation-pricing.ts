/* eslint-disable @typescript-eslint/no-explicit-any */
"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getCurrentHotel, requireUser } from "@/lib/auth";
import { requireHotelPermission } from "@/lib/auth/require-permission";
import { createClient } from "@/lib/supabase/server";
import { actionError, formString, safeRedirectPath } from "@/server/actions/helpers";
import { buildReservationNightSnapshots, type ReservationPriceMode } from "@/lib/reservation-pricing/calculate";
import { loadReservationAutomaticQuote } from "@/lib/reservation-pricing/quote";
import { displayToCents } from "@/lib/validations/folio";

const path = "/reservations";

async function currentHotel(errorPath = path) {
  const user = await requireUser();
  const hotel = await getCurrentHotel(user.id);
  if (!hotel) actionError(errorPath, "Create a hotel first.");
  return hotel;
}

function modeFromForm(value: string): ReservationPriceMode {
  if (value === "automatic" || value === "manual_nightly" || value === "manual_total") return value;
  actionError(path, "Invalid pricing mode.");
}

function nightPayload(nights: ReturnType<typeof buildReservationNightSnapshots>) {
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
  const mode = modeFromForm(formString(formData, "price_mode") || "manual_nightly");
  const status = formString(formData, "pricing_status") === "confirmed" ? "confirmed" : "draft";
  const ratePlanId = formString(formData, "rate_plan_id") || null;
  const reason = formString(formData, "reason") || null;
  if (mode !== "automatic") await requireHotelPermission(hotel.id, "reservation.pricing_override");
  const supabase = await createClient();
  const { data: reservation, error } = await supabase
    .from("reservations")
    .select("id, hotel_id, room_id, rate_plan_id, check_in, check_out, adults, children")
    .eq("hotel_id", hotel.id)
    .eq("id", reservationId)
    .maybeSingle();
  if (error) actionError(returnTo, error.message);
  if (!reservation) actionError(returnTo, "Reservation not found.");
  const pricedReservation = reservation as any;
  const manualNightlyRaw = formString(formData, "manual_nightly_price");
  const manualTotalRaw = formString(formData, "manual_total_price");
  const manualNightly = displayToCents(manualNightlyRaw);
  const manualTotal = displayToCents(manualTotalRaw);
  if (mode === "manual_nightly" && !manualNightlyRaw) actionError(returnTo, "Enter a manual nightly price.");
  if (mode === "manual_total" && !manualTotalRaw) actionError(returnTo, "Enter a manual total price.");
  if ((mode === "manual_nightly" && manualNightly === 0) || (mode === "manual_total" && manualTotal === 0)) {
    if (!reason) actionError(returnTo, "A reason is required for zero-price pricing.");
  }
  const automatic = mode === "automatic" ? await loadReservationAutomaticQuote(supabase as any, pricedReservation, ratePlanId) : null;
  const nights = buildReservationNightSnapshots({
    checkIn: pricedReservation.check_in,
    checkOut: pricedReservation.check_out,
    mode,
    automaticNights: automatic?.nights,
    manualNightlyCents: manualNightly ?? 0,
    manualTotalCents: manualTotal ?? 0,
  });
  const { error: rpcError } = await (supabase as any).rpc("save_reservation_pricing_snapshot", {
    p_hotel_id: hotel.id,
    p_reservation_id: reservationId,
    p_price_mode: mode,
    p_rate_plan_id: ratePlanId,
    p_currency: automatic?.quote.currency ?? hotel.currency,
    p_pricing_status: status,
    p_nights: nightPayload(nights),
    p_reason: reason,
  });
  if (rpcError) actionError(returnTo, rpcError.message);
  revalidatePath(path);
  redirect(returnTo);
}

export async function postReservationNight(formData: FormData) {
  const returnTo = safeRedirectPath(formString(formData, "return_to"), path);
  const hotel = await currentHotel(returnTo);
  await requireHotelPermission(hotel.id, "reservation.pricing_edit");
  const nightId = formString(formData, "night_price_id");
  const reason = formString(formData, "reason") || "Post accommodation";
  const supabase = await createClient();
  const { error } = await (supabase as any).rpc("post_reservation_accommodation_night", {
    p_hotel_id: hotel.id,
    p_reservation_night_price_id: nightId,
    p_reason: reason,
  });
  if (error) actionError(returnTo, error.message);
  revalidatePath(path);
  redirect(returnTo);
}

async function postReservationSet(formData: FormData, rpc: string, defaultReason: string) {
  const returnTo = safeRedirectPath(formString(formData, "return_to"), path);
  const hotel = await currentHotel(returnTo);
  await requireHotelPermission(hotel.id, "reservation.pricing_edit");
  const supabase = await createClient();
  const { error } = await (supabase as any).rpc(rpc, {
    p_hotel_id: hotel.id,
    p_reservation_id: formString(formData, "reservation_id"),
    p_reason: formString(formData, "reason") || defaultReason,
  });
  if (error) actionError(returnTo, error.message);
  revalidatePath(path);
  redirect(returnTo);
}

export async function postReservationFullStay(formData: FormData) { return postReservationSet(formData, "post_full_reservation_stay", "Post full stay"); }
export async function postNextReservationNight(formData: FormData) { return postReservationSet(formData, "post_next_reservation_night", "Post next night"); }
export async function postReservationBusinessDate(formData: FormData) { return postReservationSet(formData, "post_reservation_business_date", "Post business date night"); }
export async function postAllDueReservationNights(formData: FormData) { return postReservationSet(formData, "post_all_due_reservation_nights", "Post due nights"); }
