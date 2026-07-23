/* eslint-disable @typescript-eslint/no-explicit-any */
"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getCurrentHotel, requireUser } from "@/lib/auth";
import { requireHotelPermission } from "@/lib/auth/require-permission";
import { createClient } from "@/lib/supabase/server";
import { actionError, formString, safeRedirectPath } from "@/server/actions/helpers";
import { buildReservationNightSnapshots, type ReservationPriceMode } from "@/lib/reservation-pricing/calculate";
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
    .select("id, check_in, check_out")
    .eq("hotel_id", hotel.id)
    .eq("id", reservationId)
    .maybeSingle();
  if (error) actionError(returnTo, error.message);
  if (!reservation) actionError(returnTo, "Reservation not found.");
  const manualNightly = displayToCents(formString(formData, "manual_nightly_price"));
  const manualTotal = displayToCents(formString(formData, "manual_total_price"));
  const nights = buildReservationNightSnapshots({
    checkIn: reservation.check_in,
    checkOut: reservation.check_out,
    mode,
    manualNightlyCents: manualNightly ?? 0,
    manualTotalCents: manualTotal ?? 0,
  });
  const { error: rpcError } = await (supabase as any).rpc("save_reservation_pricing_snapshot", {
    p_hotel_id: hotel.id,
    p_reservation_id: reservationId,
    p_price_mode: mode,
    p_rate_plan_id: ratePlanId,
    p_currency: hotel.currency,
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

export async function postReservationFullStay(formData: FormData) {
  const returnTo = safeRedirectPath(formString(formData, "return_to"), path);
  const hotel = await currentHotel(returnTo);
  await requireHotelPermission(hotel.id, "reservation.pricing_edit");
  const reservationId = formString(formData, "reservation_id");
  const supabase = await createClient();
  const { data: nights, error } = await (supabase.from("reservation_night_prices" as never) as any)
    .select("id")
    .eq("hotel_id", hotel.id)
    .eq("reservation_id", reservationId)
    .eq("posting_status", "unposted")
    .order("stay_date");
  if (error) actionError(returnTo, error.message);
  for (const night of nights ?? []) {
    const { error: rpcError } = await (supabase as any).rpc("post_reservation_accommodation_night", {
      p_hotel_id: hotel.id,
      p_reservation_night_price_id: night.id,
      p_reason: "Post full stay",
    });
    if (rpcError) actionError(returnTo, rpcError.message);
  }
  revalidatePath(path);
  redirect(returnTo);
}
