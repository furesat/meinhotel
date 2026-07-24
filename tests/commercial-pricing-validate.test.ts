import test from "node:test";
import assert from "node:assert/strict";
import { validatePricingNightsPayload } from "../lib/commercial-pricing/validate-nights";
import { isCommercialPricingError } from "../lib/commercial-pricing/errors";

const STAY = { checkIn: "2026-08-01", checkOut: "2026-08-03" };

function goodNight(date: string, over: Record<string, unknown> = {}) {
  return {
    stay_date: date,
    source: "rate_engine",
    original_base_cents: 10000,
    manual_base_cents: null,
    discount_cents: 0,
    tax_cents: 1000,
    final_cents: 11000,
    ...over,
  };
}

function reasonOf(fn: () => unknown): string {
  try {
    fn();
  } catch (err) {
    assert.ok(isCommercialPricingError(err), "expected CommercialPricingError");
    if (isCommercialPricingError(err)) {
      assert.equal(err.code, "invalid_night_payload");
      return err.detail.reason ?? "";
    }
  }
  assert.fail("expected a throw");
}

test("valid two-night payload passes and normalizes", () => {
  const nights = validatePricingNightsPayload(
    [goodNight("2026-08-01"), goodNight("2026-08-02")],
    STAY,
  );
  assert.equal(nights.length, 2);
  assert.equal(nights[0].final_cents, 11000);
});

test("non-array payload is rejected", () => {
  assert.match(reasonOf(() => validatePricingNightsPayload({} as unknown, STAY)), /not_an_array/);
});

test("non-object night entry is rejected", () => {
  assert.match(
    reasonOf(() => validatePricingNightsPayload(["nope", goodNight("2026-08-02")], STAY)),
    /night_not_object/,
  );
});

test("missing required key is rejected", () => {
  const bad = goodNight("2026-08-01");
  delete (bad as Record<string, unknown>).final_cents;
  assert.match(reasonOf(() => validatePricingNightsPayload([bad, goodNight("2026-08-02")], STAY)), /missing_key:final_cents/);
});

test("null required value is rejected", () => {
  assert.match(
    reasonOf(() => validatePricingNightsPayload([goodNight("2026-08-01", { tax_cents: null }), goodNight("2026-08-02")], STAY)),
    /null_value:tax_cents/,
  );
});

test("unknown field is rejected", () => {
  assert.match(
    reasonOf(() => validatePricingNightsPayload([goodNight("2026-08-01", { hacked: 1 }), goodNight("2026-08-02")], STAY)),
    /unknown_field:hacked/,
  );
});

test("malformed date is rejected", () => {
  assert.match(
    reasonOf(() => validatePricingNightsPayload([goodNight("2026-13-40"), goodNight("2026-08-02")], STAY)),
    /malformed_date/,
  );
});

test("malformed integer cents is rejected", () => {
  assert.match(
    reasonOf(() => validatePricingNightsPayload([goodNight("2026-08-01", { final_cents: 1000.5 }), goodNight("2026-08-02")], STAY)),
    /cents_invalid:final_cents/,
  );
  assert.match(
    reasonOf(() => validatePricingNightsPayload([goodNight("2026-08-01", { discount_cents: -1 }), goodNight("2026-08-02")], STAY)),
    /cents_invalid:discount_cents/,
  );
});

test("duplicate date is rejected", () => {
  assert.match(
    reasonOf(() => validatePricingNightsPayload([goodNight("2026-08-01"), goodNight("2026-08-01")], STAY)),
    /duplicate_date/,
  );
});

test("missing date is rejected (count mismatch or missing night)", () => {
  // One night for a two-night stay → count mismatch.
  assert.match(reasonOf(() => validatePricingNightsPayload([goodNight("2026-08-01")], STAY)), /night_count_mismatch/);
  // Right count but wrong date → missing_night.
  assert.match(
    reasonOf(() => validatePricingNightsPayload([goodNight("2026-08-01"), goodNight("2026-08-05")], STAY)),
    /missing_night:2026-08-02/,
  );
});

test("invalid source is rejected", () => {
  assert.match(
    reasonOf(() => validatePricingNightsPayload([goodNight("2026-08-01", { source: "forged" }), goodNight("2026-08-02")], STAY)),
    /invalid_source/,
  );
});

test("invalid arithmetic on a rate_engine night is rejected", () => {
  // final != base + tax - discount
  assert.match(
    reasonOf(() => validatePricingNightsPayload([goodNight("2026-08-01", { final_cents: 99999 }), goodNight("2026-08-02")], STAY)),
    /arithmetic_mismatch/,
  );
  // discount greater than gross
  assert.match(
    reasonOf(() =>
      validatePricingNightsPayload(
        [goodNight("2026-08-01", { discount_cents: 999999, final_cents: 0 }), goodNight("2026-08-02")],
        STAY,
      ),
    ),
    /discount_exceeds_gross/,
  );
});

test("manual sources set final directly and skip the automatic identity", () => {
  const nights = validatePricingNightsPayload(
    [
      { stay_date: "2026-08-01", source: "manual_nightly", original_base_cents: 0, manual_base_cents: 15000, discount_cents: 0, tax_cents: 0, final_cents: 15000 },
      { stay_date: "2026-08-02", source: "manual_night_override", original_base_cents: 12000, manual_base_cents: 18000, discount_cents: 0, tax_cents: 0, final_cents: 18000 },
    ],
    STAY,
  );
  assert.deepEqual(nights.map((n) => n.final_cents), [15000, 18000]);
});
