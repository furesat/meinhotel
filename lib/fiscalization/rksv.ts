// Austrian cash-register rules (RKSV, §131b BAO) — the data side.
//
// What we can build without any external API, so a certified provider
// (fiskaltrust.Middleware, A-Trust/GlobalTrust cloud signature + own RKSV
// engine, …) only has to be plugged in behind FiscalizationProvider:
//
//   * which payments are Barumsätze (cash AND card — Bankomat/Kreditkarte);
//   * the receipt payload every RKSV signer needs: the gross amount per VAT
//     bucket (Betrag-Satz-Normal 20 %, -Ermäßigt-1 10 %, -Ermäßigt-2 13 %,
//     -Null 0 %, -Besonders 19 %), receipt kind, cash-register id, timestamp;
//   * which closing receipts are due (Monatsbeleg every month end,
//     Jahresbeleg at year end);
//   * a readiness checklist for the settings screen.
//
// Deliberately NOT here: signatures, the receipt chain, the encrypted
// turnover counter, DEP export, FinanzOnline registration. Those belong to
// the certified signing side; faking them would make receipts look legal
// when they are not.

export type RksvBucket = "normal" | "ermaessigt1" | "ermaessigt2" | "null" | "besonders";
export const RKSV_BUCKET_RATES: Record<RksvBucket, number> = {
  normal: 20,
  ermaessigt1: 10,
  ermaessigt2: 13,
  null: 0,
  besonders: 19,
};
const BUCKET_BY_RATE = new Map(Object.entries(RKSV_BUCKET_RATES).map(([bucket, rate]) => [rate, bucket as RksvBucket]));

export type BucketAmounts = Record<RksvBucket, number>;
export const emptyBuckets = (): BucketAmounts => ({ normal: 0, ermaessigt1: 0, ermaessigt2: 0, null: 0, besonders: 0 });

/** Barumsatz under §131b BAO: cash and card. Bank transfer / other online are not. */
export function isBarumsatz(method: string | null | undefined): boolean {
  return method === "cash" || method === "card";
}

/** The RKSV bucket of an Austrian VAT rate, or null for a rate RKSV has no bucket for. */
export function bucketForRate(ratePercent: number): RksvBucket | null {
  const rate = Math.round(Number(ratePercent) * 100) / 100;
  return BUCKET_BY_RATE.get(rate) ?? null;
}

export type TaxLine = { grossCents: number; taxRatePercent: number };

/** Gross per bucket for a set of lines; lines with a non-Austrian rate are reported, not guessed. */
export function taxBreakdown(lines: readonly TaxLine[]): { buckets: BucketAmounts; unmappedRates: number[] } {
  const buckets = emptyBuckets();
  const unmapped = new Set<number>();
  for (const line of lines) {
    const bucket = bucketForRate(line.taxRatePercent);
    if (!bucket) {
      unmapped.add(Number(line.taxRatePercent));
      continue;
    }
    buckets[bucket] += Math.round(line.grossCents);
  }
  return { buckets, unmappedRates: [...unmapped].sort((a, b) => a - b) };
}

/**
 * Split a payment amount over the VAT buckets of what it pays, proportionally
 * (largest remainder, so the parts always add up to the amount exactly). A
 * partial payment of an invoice carries the invoice's VAT mix.
 */
export function allocateToBuckets(amountCents: number, base: BucketAmounts): BucketAmounts {
  const out = emptyBuckets();
  const keys = (Object.keys(base) as RksvBucket[]).filter((k) => base[k] > 0);
  const total = keys.reduce((sum, k) => sum + base[k], 0);
  if (!total || !amountCents) return out;
  const sign = amountCents < 0 ? -1 : 1;
  const amount = Math.abs(Math.round(amountCents));
  let assigned = 0;
  const remainders = keys.map((k) => {
    const exact = (amount * base[k]) / total;
    const floor = Math.floor(exact);
    out[k] = floor;
    assigned += floor;
    return { k, rest: exact - floor };
  });
  remainders.sort((a, b) => b.rest - a.rest || a.k.localeCompare(b.k));
  for (let i = 0; assigned < amount; i = (i + 1) % remainders.length) {
    out[remainders[i].k] += 1;
    assigned += 1;
  }
  if (sign < 0) for (const k of keys) out[k] = -out[k];
  return out;
}

export type RksvReceiptKind = "sale" | "refund" | "start" | "null" | "month" | "year" | "close";

export type FiscalReceipt = {
  kind: RksvReceiptKind;
  /** Kassen-ID registered with FinanzOnline. */
  cashRegisterId: string;
  /** Stable id of the business record (payment id / closing key) — idempotency for the provider. */
  reference: string;
  occurredAt: string;
  currency: string;
  paymentMethod: "cash" | "card" | null;
  /** Gross per VAT bucket; refunds negative. */
  amounts: BucketAmounts;
  totalCents: number;
};

export function buildPaymentReceipt(input: {
  paymentId: string;
  type: "charge" | "refund";
  method: "cash" | "card";
  amountCents: number;
  paidAt: string;
  currency: string;
  cashRegisterId: string;
  base: BucketAmounts;
}): FiscalReceipt {
  const signed = input.type === "refund" ? -Math.abs(input.amountCents) : Math.abs(input.amountCents);
  const amounts = allocateToBuckets(signed, input.base);
  return {
    kind: input.type === "refund" ? "refund" : "sale",
    cashRegisterId: input.cashRegisterId,
    reference: `payment:${input.paymentId}`,
    occurredAt: input.paidAt,
    currency: input.currency,
    paymentMethod: input.method,
    amounts,
    totalCents: signed,
  };
}

/** Closing receipts due after closing `businessDate` (YYYY-MM-DD): Monatsbeleg at month end, plus Jahresbeleg in December. */
export function closingReceiptsDue(businessDate: string): ("month" | "year")[] {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(businessDate);
  if (!m) return [];
  const next = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + 1));
  if (next.getUTCDate() !== 1) return [];
  return next.getUTCMonth() === 0 ? ["month", "year"] : ["month"];
}

export type RksvSettings = {
  mode: "none" | "provider";
  providerName: string;
  credentialsConfigured: boolean;
  cashRegisterId: string;
  registeredOn: string;
};

export function readRksvSettings(settings: unknown, credentialsConfigured: boolean): RksvSettings {
  const s = settings && typeof settings === "object" && !Array.isArray(settings) ? (settings as Record<string, unknown>) : {};
  const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  return {
    mode: s.fiscalization_mode === "provider" ? "provider" : "none",
    providerName: text(s.fiscal_provider_name),
    credentialsConfigured,
    cashRegisterId: text(s.rksv_cash_register_id),
    registeredOn: /^\d{4}-\d{2}-\d{2}$/.test(text(s.rksv_registered_on)) ? text(s.rksv_registered_on) : "",
  };
}

export type RksvCheck = "provider" | "credentials" | "cashRegisterId" | "registered" | "taxRates";

/** What is still missing before receipts can be signed. Empty = ready. */
export function rksvMissing(settings: RksvSettings, unmappedTaxRates: readonly number[] = []): RksvCheck[] {
  const missing: RksvCheck[] = [];
  if (settings.mode !== "provider" || !settings.providerName) missing.push("provider");
  if (!settings.credentialsConfigured) missing.push("credentials");
  if (!/^[A-Za-z0-9._-]{1,64}$/.test(settings.cashRegisterId)) missing.push("cashRegisterId");
  if (!settings.registeredOn) missing.push("registered");
  if (unmappedTaxRates.length) missing.push("taxRates");
  return missing;
}
