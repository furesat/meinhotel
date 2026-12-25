/* eslint-disable @typescript-eslint/no-explicit-any */
// Gives a saved reservation its price from the hotel's own rates, through the
// same trusted commit the "edit" path uses. A price that already exists is an
// agreement with the guest and is never replaced here.

import { commercialPricingMessage, isCommercialPricingError } from "@/lib/commercial-pricing/errors";
import type { AppLanguage } from "@/lib/i18n";
import { buildReservationNightSnapshots } from "@/lib/reservation-pricing/calculate";
import { pricingCoversStay, stayPriceNotice } from "@/lib/reservation-pricing/new-stay-notice";
import { commitServerQuote, reloadReservationPricingFacts, resolveServerQuote } from "@/server/reservation-pricing/commit";

// Codes the desk can act on; everything else only says that a price is missing.
const ACTIONABLE = new Set(["child_ages_required", "child_age_missing", "child_count_mismatch", "child_band_missing"]);

/** Returns the sentence the desk must read, or null when the stay is priced. */
export async function priceSavedStay(
  supabase: any,
  actorId: string,
  hotel: { id: string; currency: string; timezone?: string | null },
  reservationId: string,
  language: AppLanguage,
): Promise<string | null> {
  try {
    const facts = await reloadReservationPricingFacts(supabase, hotel.id, reservationId);
    if (!facts) return stayPriceNotice("unpriced", language);
    const { data: nights, error } = await (supabase.from("reservation_night_prices" as never) as any)
      .select("stay_date")
      .eq("hotel_id", hotel.id)
      .eq("reservation_id", reservationId);
    if (error) return stayPriceNotice("unpriced", language);
    if (nights?.length) {
      const covers = pricingCoversStay(nights.map((night: any) => String(night.stay_date)), facts.checkIn, facts.checkOut);
      return stayPriceNotice(covers ? "priced" : "changed", language);
    }
    const quote = await resolveServerQuote(supabase, hotel, facts, null);
    const saved = await commitServerQuote({
      actorId,
      hotelId: hotel.id,
      reservationId,
      expectedVersion: facts.snapshotVersion,
      contractId: null,
      pricingStatus: "draft",
      payload: quote.payload,
    });
    return stayPriceNotice(saved.ok ? "priced" : "unpriced", language);
  } catch (error) {
    // The reservation itself is saved: a missing price is a notice, never a failure.
    if (isCommercialPricingError(error)) {
      return stayPriceNotice("unpriced", language, ACTIONABLE.has(error.code) ? commercialPricingMessage(error.code, language, error.detail) : undefined);
    }
    console.error("pms:price-saved-stay", error);
    return stayPriceNotice("unpriced", language);
  }
}

/** Stores a nightly price typed by the desk as the price of the stay. */
export async function saveManualStayPrice(
  supabase: any,
  hotel: { id: string; currency: string },
  stay: { reservationId: string; checkIn: string; checkOut: string; nightlyCents: number },
  language: AppLanguage,
): Promise<string | null> {
  const nights = buildReservationNightSnapshots({
    checkIn: stay.checkIn,
    checkOut: stay.checkOut,
    mode: "manual_nightly",
    manualNightlyCents: stay.nightlyCents,
  });
  const { error } = await supabase.rpc("save_reservation_pricing_snapshot", {
    p_hotel_id: hotel.id,
    p_reservation_id: stay.reservationId,
    p_price_mode: "manual_nightly",
    p_rate_plan_id: null,
    p_currency: hotel.currency,
    p_pricing_status: "draft",
    p_nights: nights.map((night) => ({
      stay_date: night.stayDate,
      source: night.source,
      original_base_cents: night.originalBaseCents,
      manual_base_cents: night.manualBaseCents,
      discount_cents: night.discountCents,
      tax_cents: night.taxCents,
      final_cents: night.finalCents,
    })),
    p_reason: null,
  });
  return stayPriceNotice(error ? "unpriced" : "priced", language);
}
