import { calculateQuote } from "./calculateQuote";
import type { AgeBand, ChildInput, ChildPricingRule, PromotionRule, RateCalendarRow, RatePlan, RoomType, TaxRule } from "./types";

export type StayAccommodationNight = { date: string; grossCents: number };
export type StayAccommodation = {
  currency: string;
  nights: StayAccommodationNight[];
  /** Sum of nightly accommodation gross before promotions and added taxes. */
  subtotalCents: number;
  /** Positive magnitude of the promotion discount (0 when none applies). */
  discountCents: number;
  /** Added-on-top rate-engine taxes (non `included_in_price`), 0 when none. */
  taxCents: number;
  /** subtotal - discount + tax (equals the rate engine quote total). */
  totalCents: number;
};

export type ResolveStayAccommodationConfig = {
  roomType: RoomType | null | undefined;
  ratePlan: RatePlan | null | undefined;
  rateCalendar: RateCalendarRow[];
  ageBands?: AgeBand[];
  childPricingRules?: ChildPricingRule[];
  promotionRules?: PromotionRule[];
  taxRules?: TaxRule[];
  input: { checkIn: string; checkOut: string; adults: number; children?: ChildInput[] };
};

/**
 * Derive the accommodation pricing for a stay from the configurable rate engine:
 * nightly room gross plus promotion discount and added (non-included) taxes.
 * Returns null whenever the rate engine is not usable for this reservation (no
 * room type / rate plan linked, no calendar rows, unsupported pricing model,
 * capacity overflow, or a gap night with no configured rate) so callers can fall
 * back to the static category price.
 *
 * The invoice total built from {subtotal - discount + tax} equals the engine
 * quote total. Taxes flagged `included_in_price` stay inside the nightly gross
 * (mirroring the invoice's gross-inclusive line model); only added-on-top taxes
 * surface in `taxCents`.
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
      promotionRules: config.promotionRules ?? [],
      taxRules: config.taxRules ?? [],
    });
    const nights = quote.nights.map((night) => ({
      date: night.date,
      grossCents: night.baseCents + night.adultExtraCents + night.childCents + night.mealCents,
    }));
    if (nights.length === 0 || nights.some((night) => night.grossCents <= 0)) return null;
    const subtotalCents = nights.reduce((sum, night) => sum + night.grossCents, 0);
    const discountCents = Math.max(0, -quote.discountCents);
    const taxCents = Math.max(0, quote.taxCents);
    return { currency: quote.currency, nights, subtotalCents, discountCents, taxCents, totalCents: subtotalCents - discountCents + taxCents };
  } catch {
    return null;
  }
}
