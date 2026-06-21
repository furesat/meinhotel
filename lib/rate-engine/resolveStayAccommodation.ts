import { calculateQuote } from "./calculateQuote";
import type { AgeBand, ChildInput, ChildPricingRule, RateCalendarRow, RatePlan, RoomType } from "./types";

export type StayAccommodationNight = { date: string; grossCents: number };
export type StayAccommodation = { currency: string; nights: StayAccommodationNight[]; totalCents: number };

export type ResolveStayAccommodationConfig = {
  roomType: RoomType | null | undefined;
  ratePlan: RatePlan | null | undefined;
  rateCalendar: RateCalendarRow[];
  ageBands?: AgeBand[];
  childPricingRules?: ChildPricingRule[];
  input: { checkIn: string; checkOut: string; adults: number; children?: ChildInput[] };
};

/**
 * Derive the nightly accommodation gross (room + extra adults + child charges)
 * from the configurable rate engine for a stay. Returns null whenever the rate
 * engine is not usable for this reservation (no room type / rate plan linked, no
 * calendar rows, unsupported pricing model, capacity overflow, or a gap night
 * with no configured rate) so callers can fall back to the static category price.
 *
 * Promotions and rate-engine tax rules are intentionally excluded here: the
 * invoice keeps its own gross-inclusive tax_rate_percent and separate city-tax
 * line, so this resolver only replaces the *price source* of the room line.
 */
export function resolveStayAccommodation(config: ResolveStayAccommodationConfig): StayAccommodation | null {
  const { roomType, ratePlan, rateCalendar } = config;
  if (!roomType || !ratePlan || rateCalendar.length === 0) return null;
  if (ratePlan.pricing_model !== "PER_ROOM") return null;
  try {
    const quote = calculateQuote({
      input: {
        hotelId: roomType.hotel_id,
        roomTypeId: roomType.id,
        ratePlanId: ratePlan.id,
        checkIn: config.input.checkIn,
        checkOut: config.input.checkOut,
        adults: config.input.adults,
        children: config.input.children ?? [],
      },
      roomType,
      ratePlan,
      ageBands: config.ageBands ?? [],
      rateCalendar,
      childPricingRules: config.childPricingRules ?? [],
      promotionRules: [],
      taxRules: [],
    });
    const nights = quote.nights.map((night) => ({
      date: night.date,
      grossCents: night.baseCents + night.adultExtraCents + night.childCents + night.mealCents,
    }));
    if (nights.length === 0 || nights.some((night) => night.grossCents <= 0)) return null;
    const totalCents = nights.reduce((sum, night) => sum + night.grossCents, 0);
    return { currency: quote.currency, nights, totalCents };
  } catch {
    return null;
  }
}
