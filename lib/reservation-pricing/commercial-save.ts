// Pure: turn a resolved commercial quote into the trusted-save payload — the
// nightly breakdown in HOTEL (local) currency (so it posts to the folio in the
// hotel's currency) and the immutable snapshot that freezes exactly what was
// priced. Every night satisfies final = original_base + tax - discount, so the
// DB night constraint accepts it and the total is the sum of the nights.

import { convertCents } from "@/lib/commercial-pricing/currency";
import type { CommercialQuoteResult } from "@/lib/commercial-pricing/types";

/** Bump when the resolver's maths or the snapshot shape changes. */
export const RESERVATION_PRICING_RESOLVER_VERSION = "commercial-1";

export type CommercialSaveNight = {
  stay_date: string;
  original_base_cents: number;
  discount_cents: number;
  tax_cents: number;
  final_cents: number;
  commission_cents: number;
  source: "rate_engine";
};

export type CommercialSavePayload = {
  currency: string;
  foreignCurrency: string;
  exchangeRate: number;
  exchangeRateType: string;
  exchangeRateDate: string;
  agencyId: string | null;
  contractId: string | null;
  ratePlanId: string | null;
  resolverVersion: string;
  totalLocalCents: number;
  commissionLocalCents: number;
  nights: CommercialSaveNight[];
  /** Frozen, explainable snapshot persisted verbatim (never trusted for money). */
  snapshot: Record<string, unknown>;
};

export function buildCommercialPricingSave(
  quote: CommercialQuoteResult,
  opts: { hotelCurrency: string; childAgeBySlot?: { slotKey: string; age: number }[]; adults?: number },
): CommercialSavePayload {
  const rate = quote.exchangeRate;
  const nights: CommercialSaveNight[] = quote.nights.map((t) => {
    const grossForeign = t.baseCents + t.extraAdultCents + t.extraBedCents + t.childCents + t.boardCents;
    const original = convertCents(grossForeign, rate);
    const discount = convertCents(t.discountCents, rate);
    const tax = convertCents(t.taxCents, rate);
    const final = Math.max(0, original + tax - discount);
    return {
      stay_date: t.date,
      original_base_cents: original,
      discount_cents: discount,
      tax_cents: tax,
      final_cents: final,
      commission_cents: convertCents(t.commissionCents, rate),
      source: "rate_engine",
    };
  });
  const totalLocalCents = nights.reduce((sum, n) => sum + n.final_cents, 0);
  const commissionLocalCents = nights.reduce((sum, n) => sum + n.commission_cents, 0);

  return {
    currency: opts.hotelCurrency,
    foreignCurrency: quote.currency,
    exchangeRate: quote.exchangeRate,
    exchangeRateType: quote.exchangeRateType,
    exchangeRateDate: quote.exchangeRateDate,
    agencyId: quote.trace.agencyId,
    contractId: quote.trace.contractId,
    ratePlanId: quote.trace.ratePlanId,
    resolverVersion: RESERVATION_PRICING_RESOLVER_VERSION,
    totalLocalCents,
    commissionLocalCents,
    nights,
    snapshot: {
      resolverVersion: RESERVATION_PRICING_RESOLVER_VERSION,
      currency: opts.hotelCurrency,
      foreignCurrency: quote.currency,
      exchangeRate: quote.exchangeRate,
      exchangeRateType: quote.exchangeRateType,
      exchangeRateDate: quote.exchangeRateDate,
      adults: opts.adults ?? null,
      childAgeBySlot: opts.childAgeBySlot ?? [],
      candidate: quote.trace,
      totalForeignCents: quote.totalForeignCents,
      totalLocalCents,
      commissionForeignCents: quote.commissionForeignCents,
      nights: quote.nights,
      restrictions: quote.restrictions,
    },
  };
}
