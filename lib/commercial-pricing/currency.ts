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
  /** numeric(18,8) — preserved as its original string when it came from the DB,
   *  so `convertCents` can consume it without a lossy number conversion. */
  rate: number | string;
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
function lookupRate(rates: ExchangeRateSnapshot[], from: string, to: string, onDate: string): number | string | null {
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
    fixedRate?: number | string | null;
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
    if (opts.fixedRate == null || Number(opts.fixedRate) <= 0) return null;
    return { fromCurrency: from, toCurrency: to, rate: opts.fixedRate, rateType: "fixed", rateDate };
  }
  const rate = lookupRate(opts.rates ?? [], from, to, rateDate);
  if (rate == null || Number(rate) <= 0) return null;
  return { fromCurrency: from, toCurrency: to, rate, rateType: opts.rateType, rateDate };
}

const SCALE = BigInt(100000000); // 1e8 — numeric(18,8)
const ZERO = BigInt(0);
const TWO = BigInt(2);
const TEN8 = BigInt(100000000);

/**
 * Parse a decimal string into an exact integer scaled by 1e8 (numeric(18,8)),
 * rounding half-up at the 8th fractional digit. No floating-point is involved.
 */
function scaleDecimalString(raw: string): bigint {
  const m = /^\s*(-)?(\d+)(?:\.(\d+))?\s*$/.exec(raw);
  if (!m) throw new Error(`Invalid decimal rate '${raw}'.`);
  const neg = m[1] === "-";
  const intPart = m[2];
  const frac = m[3] ?? "";
  let scaled: bigint;
  if (frac.length <= 8) {
    scaled = BigInt(intPart) * TEN8 + BigInt(frac.padEnd(8, "0"));
  } else {
    scaled = BigInt(intPart) * TEN8 + BigInt(frac.slice(0, 8));
    if (frac.charCodeAt(8) - 48 >= 5) scaled += BigInt(1); // round half-up at 8dp
  }
  return neg ? -scaled : scaled;
}

/** A numeric(18,8) exchange rate as an exact 1e8-scaled BigInt. Strings are
 *  parsed digit-exactly; numbers use their shortest round-trip decimal
 *  (`toString`), so no `rate * 1e8` float multiply ever runs. */
function rateToScaledBigInt(rate: number | string): bigint {
  if (typeof rate === "string") return scaleDecimalString(rate);
  if (!Number.isFinite(rate)) throw new Error("Rate must be finite.");
  const s = rate.toString();
  return scaleDecimalString(/e/i.test(s) ? rate.toFixed(8) : s);
}

/**
 * Convert foreign cents → local cents deterministically. The rate (a
 * numeric(18,8) value passed as a decimal string or number) is scaled to an
 * 8-decimal integer and the whole multiply/divide runs in BigInt, so no
 * JavaScript floating-point error can enter a persisted financial amount.
 * Rounding is half-away-from-zero.
 */
export function convertCents(foreignCents: number, rate: number | string): number {
  if (!Number.isFinite(foreignCents)) throw new Error("convertCents requires a finite amount.");
  const rateScaled = rateToScaledBigInt(rate);
  const cents = BigInt(Math.trunc(foreignCents));
  const product = cents * rateScaled; // scaled by 1e8
  const negative = product < ZERO;
  const magnitude = negative ? -product : product;
  const rounded = (magnitude + SCALE / TWO) / SCALE; // half-away-from-zero
  return Number(negative ? -rounded : rounded);
}
