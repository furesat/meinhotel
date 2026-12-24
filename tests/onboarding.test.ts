import test from "node:test";
import assert from "node:assert/strict";
import { setupProgress, setupSteps, type SetupInput } from "@/lib/onboarding/checklist";
import { setupStrings } from "@/lib/onboarding/i18n";
import { buildStartingRates, parsePriceCents } from "@/lib/rates/starting-calendar";
import { rateManagementStrings } from "@/lib/rates/management-i18n";

const fresh: SetupInput = { hotel: { country: "AT", settings: {} }, roomCount: 0, futureRateCount: 0, foodTaxPercents: [10] };
const open = (input: SetupInput) => setupSteps(input).filter((step) => !step.done).map((step) => step.key);

test("a new Austrian hotel sees every open step, a finished one sees none", () => {
  assert.deepEqual(open(fresh), ["invoiceData", "rooms", "prices", "cityTax"]);
  const ready: SetupInput = {
    hotel: { country: "AT", tax_id: "ATU1", legal_name: "Almhof GmbH", legal_address: "Dorfstraße 1", city_tax_cents: 250, settings: {} },
    roomCount: 12, futureRateCount: 365, foodTaxPercents: [10],
  };
  assert.deepEqual(open(ready), []);
  assert.equal(setupProgress(setupSteps(ready)).complete, true);
});

test("city tax counts as entered in percent mode and is not asked outside Austria", () => {
  const vienna = { ...fresh, hotel: { country: "AT", settings: { cityTax: { mode: "percent_of_accommodation", percent: 3.2 } } } };
  assert.ok(!open(vienna).includes("cityTax"));
  assert.ok(!setupSteps({ ...fresh, hotel: { country: "DE", settings: {} } }).some((step) => step.key === "cityTax"));
});

test("the food VAT step appears only when a rate differs from 10 %", () => {
  assert.ok(open({ ...fresh, foodTaxPercents: [13] }).includes("foodTax"));
  assert.ok(!open({ ...fresh, foodTaxPercents: null }).includes("foodTax"));
  assert.ok(!open({ ...fresh, foodTaxPercents: [] }).includes("foodTax"));
});

test("starting rates cover each night once per room type and skip empty prices", () => {
  const rows = buildStartingRates({
    prices: [{ roomTypeId: "a", priceCents: 14000 }, { roomTypeId: "a", priceCents: 9900 }, { roomTypeId: "b", priceCents: 0 }],
    ratePlanId: "p", startDate: "2027-02-27", currency: "EUR", days: 3,
  });
  assert.deepEqual(rows.map((row) => [row.date, row.base_price_cents]), [["2027-02-27", 14000], ["2027-02-28", 14000], ["2027-03-01", 14000]]);
  assert.equal(buildStartingRates({ prices: [{ roomTypeId: "a", priceCents: 1 }], ratePlanId: "p", startDate: "2027-01-01", currency: "EUR" }).length, 365);
});

test("prices accept comma and dot, and nothing else", () => {
  assert.equal(parsePriceCents("120,50"), 12050);
  assert.equal(parsePriceCents(" 99.9 "), 9990);
  for (const value of ["", "0", "-5", "1.234,00", "abc", null]) assert.equal(parsePriceCents(value), null);
});

test("every language carries all setup and rate texts", () => {
  for (const language of ["en", "tr"] as const) {
    assert.deepEqual(Object.keys(setupStrings[language].steps).sort(), Object.keys(setupStrings.de.steps).sort());
    assert.deepEqual(Object.keys(rateManagementStrings[language].errors).sort(), Object.keys(rateManagementStrings.de.errors).sort());
  }
});
