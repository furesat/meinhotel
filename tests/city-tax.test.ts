import test from "node:test";
import assert from "node:assert/strict";
import { computeCityTax, DEFAULT_CITY_TAX_POLICY, readCityTaxPolicy } from "../lib/city-tax/city-tax";

test("policy: the legacy column is the per-person-night amount; settings add mode and exemptions", () => {
  assert.deepEqual(readCityTaxPolicy({}), DEFAULT_CITY_TAX_POLICY);
  assert.deepEqual(readCityTaxPolicy({ city_tax_cents: 260, settings: null }), { ...DEFAULT_CITY_TAX_POLICY, unitCents: 260 });
  assert.deepEqual(
    readCityTaxPolicy({ city_tax_cents: 0, settings: { cityTax: { mode: "percent_of_accommodation", percent: "3.2", childrenExempt: false, maxNights: 7 } } }),
    { mode: "percent_of_accommodation", unitCents: 0, percent: 3.2, childrenExempt: false, maxNights: 7 },
  );
  assert.equal(readCityTaxPolicy({ settings: { cityTax: { mode: "bogus", percent: -1 } } }).mode, "per_person_night");
});

test("per person and night: children exempt by default (Austrian state laws)", () => {
  const policy = { ...DEFAULT_CITY_TAX_POLICY, unitCents: 260 };
  assert.deepEqual(computeCityTax(policy, { adults: 2, children: 1, nights: 3 }), {
    quantity: 6,
    unitCents: 260,
    totalCents: 1_560,
    liablePersons: 2,
    chargedNights: 3,
  });
  assert.equal(computeCityTax({ ...policy, childrenExempt: false }, { adults: 2, children: 1, nights: 3 })?.totalCents, 2_340);
  assert.equal(computeCityTax(policy, { adults: 0, children: 2, nights: 3 }), null, "only exempt persons");
  assert.equal(computeCityTax({ ...policy, unitCents: 0 }, { adults: 2, children: 0, nights: 3 }), null);
});

test("a nights cap limits the charge per stay", () => {
  const policy = { ...DEFAULT_CITY_TAX_POLICY, unitCents: 200, maxNights: 7 };
  assert.equal(computeCityTax(policy, { adults: 1, children: 0, nights: 10 })?.totalCents, 1_400);
});

test("percent of net accommodation (Vienna 3.2 %)", () => {
  const policy = { ...DEFAULT_CITY_TAX_POLICY, mode: "percent_of_accommodation" as const, percent: 3.2 };
  assert.deepEqual(computeCityTax(policy, { adults: 2, children: 0, nights: 2, accommodationNetCents: 36_364 }), {
    quantity: 1,
    unitCents: 1_164,
    totalCents: 1_164,
    liablePersons: 2,
    chargedNights: 2,
  });
  assert.equal(computeCityTax(policy, { adults: 2, children: 0, nights: 2, accommodationNetCents: 0 }), null);
  assert.equal(computeCityTax(policy, { adults: 2, children: 0, nights: 0, accommodationNetCents: 1000 }), null);
});
