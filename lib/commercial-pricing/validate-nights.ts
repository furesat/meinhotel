// Defense-in-depth validation for a reservation nightly-pricing payload.
//
// The RPC `save_reservation_pricing_snapshot` performs its own exact-coverage
// checks in SQL, but the application must never hand it (or trust from a caller)
// a structurally invalid payload and let an uncontrolled cast error escape as a
// raw Postgres message. This pure validator rejects — explicitly and with a
// typed, translated `CommercialPricingError` — every malformed shape the task
// enumerates:
//   non-array payload · non-object night entries · missing required keys · null
//   required values · unknown fields · malformed dates · malformed integer cents
//   · duplicate dates · missing dates · invalid source · invalid arithmetic.

import { listStayNights } from "@/lib/rate-engine/date-utils";
import { CommercialPricingError } from "@/lib/commercial-pricing/errors";
import { reservationNightSources } from "@/lib/reservation-pricing/calculate";

const REQUIRED_KEYS = [
  "stay_date",
  "source",
  "original_base_cents",
  "discount_cents",
  "tax_cents",
  "final_cents",
] as const;

const ALLOWED_KEYS = new Set<string>([...REQUIRED_KEYS, "manual_base_cents"]);

const CENTS_KEYS = [
  "original_base_cents",
  "discount_cents",
  "tax_cents",
  "final_cents",
] as const;

const SOURCES = new Set<string>(reservationNightSources);
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export type PricingNightPayload = {
  stay_date: string;
  source: string;
  original_base_cents: number;
  manual_base_cents: number | null;
  discount_cents: number;
  tax_cents: number;
  final_cents: number;
};

function fail(reason: string): never {
  throw new CommercialPricingError("invalid_night_payload", { reason });
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function isValidIsoDate(v: string): boolean {
  if (!ISO_DATE.test(v)) return false;
  const [y, m, d] = v.split("-").map(Number);
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

/**
 * Validate a nightly payload against the expected stay `[checkIn, checkOut)`.
 * Returns the typed, normalized nights on success; throws
 * `CommercialPricingError('invalid_night_payload', { reason })` on any defect.
 */
export function validatePricingNightsPayload(
  payload: unknown,
  stay: { checkIn: string; checkOut: string },
): PricingNightPayload[] {
  if (!isValidIsoDate(stay.checkIn) || !isValidIsoDate(stay.checkOut)) fail("invalid_stay_range");
  if (!Array.isArray(payload)) fail("not_an_array");

  const expected = listStayNights(stay.checkIn, stay.checkOut);
  if ((payload as unknown[]).length !== expected.length) fail("night_count_mismatch");

  const seen = new Set<string>();
  const nights: PricingNightPayload[] = [];

  for (const entry of payload as unknown[]) {
    if (!isPlainObject(entry)) fail("night_not_object");

    for (const key of Object.keys(entry)) {
      if (!ALLOWED_KEYS.has(key)) fail(`unknown_field:${key}`);
    }
    for (const key of REQUIRED_KEYS) {
      if (!(key in entry)) fail(`missing_key:${key}`);
      if (entry[key] === null || entry[key] === undefined) fail(`null_value:${key}`);
    }

    const stayDate = entry.stay_date;
    if (typeof stayDate !== "string" || !isValidIsoDate(stayDate)) fail("malformed_date");
    if (seen.has(stayDate as string)) fail("duplicate_date");
    seen.add(stayDate as string);

    const source = entry.source;
    if (typeof source !== "string" || !SOURCES.has(source)) fail("invalid_source");

    for (const key of CENTS_KEYS) {
      const value = entry[key];
      if (typeof value !== "number" || !Number.isInteger(value) || value < 0) fail(`cents_invalid:${key}`);
    }
    const manual = entry.manual_base_cents ?? null;
    if (manual !== null && (typeof manual !== "number" || !Number.isInteger(manual) || manual < 0)) {
      fail("cents_invalid:manual_base_cents");
    }

    const originalBase = entry.original_base_cents as number;
    const discount = entry.discount_cents as number;
    const tax = entry.tax_cents as number;
    const final = entry.final_cents as number;

    // Rate-engine (automatic) nights must satisfy the snapshot identity
    // final = base + tax - discount exactly. Manual sources set `final`
    // directly, so only non-negativity is enforced there.
    if (source === "rate_engine") {
      if (discount > originalBase + tax) fail("discount_exceeds_gross");
      if (final !== originalBase + tax - discount) fail("arithmetic_mismatch");
    }

    nights.push({
      stay_date: stayDate as string,
      source,
      original_base_cents: originalBase,
      manual_base_cents: manual as number | null,
      discount_cents: discount,
      tax_cents: tax,
      final_cents: final,
    });
  }

  // Exact coverage: every expected stay date present exactly once, no extras.
  for (const date of expected) {
    if (!seen.has(date)) fail(`missing_night:${date}`);
  }
  return nights;
}
