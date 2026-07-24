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

/**
 * Convert foreign cents → local cents deterministically. The rate is treated as
 * a numeric(18,8) value: it is scaled to an 8-decimal integer and the whole
 * multiply/divide is done in BigInt so no JavaScript floating-point error can
 * enter a persisted financial amount. Rounding is half-away-from-zero.
 */
export function convertCents(foreignCents: number, rate: number): number {
  if (!Number.isFinite(foreignCents) || !Number.isFinite(rate)) {
    throw new Error("convertCents requires finite inputs.");
  }
  const SCALE = BigInt(100000000); // 1e8 — numeric(18,8)
  const ZERO = BigInt(0);
  const TWO = BigInt(2);
  // Round the rate to 8 decimals first (exact for any numeric(18,8) value).
  const rateScaled = BigInt(Math.round(rate * 1e8));
  const cents = BigInt(Math.trunc(foreignCents));
  const product = cents * rateScaled; // scaled by 1e8
  const negative = product < ZERO;
  const magnitude = negative ? -product : product;
  // half-away-from-zero: add half the divisor before integer division.
  const rounded = (magnitude + SCALE / TWO) / SCALE;
  const result = negative ? -rounded : rounded;
  return Number(result);
}
