/* eslint-disable @typescript-eslint/no-explicit-any */
import { calculateQuote } from "@/lib/rate-engine/calculateQuote";
import type { ChildInput, QuoteResult } from "@/lib/rate-engine/types";
import { rateEngineNightToAutomaticInput } from "@/lib/reservation-pricing/calculate";

export type ReservationAutomaticQuote = {
  quote: QuoteResult;
  nights: ReturnType<typeof rateEngineNightToAutomaticInput>[];
};

export type ReservationForPricing = {
  id?: string;
  hotel_id: string;
  room_id: string | null;
  rate_plan_id: string | null;
  check_in: string;
  check_out: string;
  adults: number | null;
  children: number | null;
};

function quoteFailure(message: string): never {
  throw new Error(message);
}

function childInputs(count: number | null | undefined): ChildInput[] {
  return Array.from({ length: Math.max(0, Number(count ?? 0)) }, () => ({ age: 10 }));
}

export async function loadReservationAutomaticQuote(db: any, reservation: ReservationForPricing, overrideRatePlanId?: string | null): Promise<ReservationAutomaticQuote> {
  const ratePlanId = overrideRatePlanId || reservation.rate_plan_id;
  if (!ratePlanId) quoteFailure("Select a rate plan before calculating automatic pricing.");
  if (!reservation.room_id) quoteFailure("Assign a room before calculating automatic pricing.");

  const { data: room, error: roomError } = await db
    .from("rooms")
    .select("id, hotel_id, category_id, room_categories(id, room_type_id)")
    .eq("hotel_id", reservation.hotel_id)
    .eq("id", reservation.room_id)
    .maybeSingle();
  if (roomError) quoteFailure(roomError.message);
  const roomTypeId = room?.room_categories?.room_type_id;
  if (!roomTypeId) quoteFailure("The assigned room category is not linked to a rate-engine room type.");

  const [roomTypeResult, ratePlanResult, ageBandsResult, rateCalendarResult, childRulesResult, occupancyRulesResult, promotionRulesResult, taxRulesResult] = await Promise.all([
    db.from("room_types").select("*").eq("hotel_id", reservation.hotel_id).eq("id", roomTypeId).maybeSingle(),
    db.from("rate_plans").select("*").eq("hotel_id", reservation.hotel_id).eq("id", ratePlanId).maybeSingle(),
    db.from("age_bands").select("*").eq("hotel_id", reservation.hotel_id).order("sort_order"),
    db.from("rate_calendar").select("*").eq("hotel_id", reservation.hotel_id).eq("room_type_id", roomTypeId).eq("rate_plan_id", ratePlanId).gte("date", reservation.check_in).lt("date", reservation.check_out).order("priority", { ascending: false }),
    db.from("child_pricing_rules").select("*").eq("hotel_id", reservation.hotel_id).eq("rate_plan_id", ratePlanId).eq("active", true),
    db.from("occupancy_pricing_rules").select("*").eq("hotel_id", reservation.hotel_id).eq("room_type_id", roomTypeId).eq("rate_plan_id", ratePlanId).eq("active", true),
    db.from("promotion_rules").select("*").eq("hotel_id", reservation.hotel_id).eq("active", true),
    db.from("tax_rules").select("*").eq("hotel_id", reservation.hotel_id).eq("active", true),
  ]);
  for (const result of [roomTypeResult, ratePlanResult, ageBandsResult, rateCalendarResult, childRulesResult, occupancyRulesResult, promotionRulesResult, taxRulesResult]) {
    if (result.error) quoteFailure(result.error.message);
  }
  if (!roomTypeResult.data) quoteFailure("The assigned room type was not found for this hotel.");
  if (!ratePlanResult.data) quoteFailure("The selected rate plan was not found for this hotel.");
  const quote = calculateQuote({
    input: {
      hotelId: reservation.hotel_id,
      roomTypeId,
      ratePlanId,
      checkIn: reservation.check_in,
      checkOut: reservation.check_out,
      adults: reservation.adults ?? 1,
      children: childInputs(reservation.children),
    },
    roomType: roomTypeResult.data,
    ratePlan: ratePlanResult.data,
    ageBands: ageBandsResult.data ?? [],
    rateCalendar: rateCalendarResult.data ?? [],
    childPricingRules: childRulesResult.data ?? [],
    occupancyPricingRules: occupancyRulesResult.data ?? [],
    promotionRules: promotionRulesResult.data ?? [],
    taxRules: taxRulesResult.data ?? [],
  });
  if (!quote.available) quoteFailure(quote.restrictions.map((r) => r.message).join(" ") || "Rate restrictions block this stay.");
  if (quote.nights.some((night) => night.totalCents <= 0 && night.baseCents <= 0)) quoteFailure("Missing nightly rates for this stay.");
  return { quote, nights: quote.nights.map(rateEngineNightToAutomaticInput) };
}
