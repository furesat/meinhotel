// Exchange-rate resolution + conversion for commercial pricing. Money stays in
// integer cents; the rate is a bounded number. A confirmed reservation freezes
// the snapshot (currency + amounts + rate value + rate type + rate date) so a
// later rate change never mutates it.

import type {
  CommercialResolverInput,
  ExchangeRateType,
  ExchangeRateSnapshot,
} from "@/lib/commercial-pricing/types";

export type ResolvedExchangeRate = {
  fromCurrency: string;
  toCurrency: string;
  rate: number;
  rateType: ExchangeRateType;
  rateDate: string;
};

function pickRateDate(rateType: ExchangeRateType, input: CommercialResolverInput): string {
  switch (rateType) {
    case "check_in_date":
      return input.checkIn;
    case "business_date":
      return input.businessDate ?? input.requestDate;
    case "booking_date":
    default:
      return input.requestDate;
  }
}

/** Newest observed rate on/at-or-before `onDate` for the currency pair. */
function lookupRate(rates: ExchangeRateSnapshot[], from: string, to: string, onDate: string): number | null {
  const matches = rates
    .filter((r) => r.fromCurrency === from && r.toCurrency === to && r.rateDate <= onDate)
    .sort((a, b) => b.rateDate.localeCompare(a.rateDate));
  return matches[0]?.rate ?? null;
}

/**
 * Resolve the exchange rate that converts `foreignCurrency` → hotel currency.
 * `fixedRate` (from the price code/contract) wins when `rateType` is 'fixed'.
 * Same-currency stays are always rate 1. Returns null when no rate is available
 * so the caller can raise a typed `currency_invalid` error rather than guess.
 */
export function resolveExchangeRate(
  input: CommercialResolverInput,
  opts: {
    foreignCurrency: string;
    rateType: ExchangeRateType;
    fixedRate?: number | null;
    rates?: ExchangeRateSnapshot[];
  },
): ResolvedExchangeRate | null {
  const to = input.hotelCurrency;
  const from = opts.foreignCurrency;
  const rateDate = opts.rateType === "fixed" ? input.requestDate : pickRateDate(opts.rateType, input);

  if (from === to) {
    return { fromCurrency: from, toCurrency: to, rate: 1, rateType: opts.rateType, rateDate };
  }
  if (opts.rateType === "fixed") {
    if (!opts.fixedRate || opts.fixedRate <= 0) return null;
    return { fromCurrency: from, toCurrency: to, rate: opts.fixedRate, rateType: "fixed", rateDate };
  }
  const rate = lookupRate(opts.rates ?? [], from, to, rateDate);
  if (rate == null || rate <= 0) return null;
  return { fromCurrency: from, toCurrency: to, rate, rateType: opts.rateType, rateDate };
}

/** Convert foreign cents → local cents with banker-free half-up rounding. */
export function convertCents(foreignCents: number, rate: number): number {
  return Math.round(foreignCents * rate);
}
