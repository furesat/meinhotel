import test from "node:test";
import assert from "node:assert/strict";
import {
  AUSTRIA_DEFAULTS,
  DEFAULT_AGE_BANDS,
  DEFAULT_BOARD_TYPES,
  DEFAULT_DEPARTMENTS,
  DEFAULT_POS_OUTLETS,
  DEFAULT_PRODUCTS,
  DEFAULT_RATE_PLANS,
  DEFAULT_RATE_TYPES,
  DEFAULT_REVENUE_CODES,
  DEFAULT_ROOM_TYPES,
  DEFAULT_TAXES,
  DEFAULT_MARKETS,
  DEFAULT_SEGMENT_GROUPS,
  DEFAULT_SEGMENTS,
  DEFAULT_SOURCE_CODES,
  DEFAULT_REASONS,
  DEFAULT_CANCELLATION_RULES,
  getCountryDefaults,
} from "../lib/defaults/master-data";

const taxKeys = new Set(DEFAULT_TAXES.map((t) => t.key));
const deptCodes = new Set(DEFAULT_DEPARTMENTS.map((d) => d.code));
const revCodes = new Set(DEFAULT_REVENUE_CODES.map((r) => r.code));

test("default codes are unique within each set", () => {
  assert.equal(deptCodes.size, DEFAULT_DEPARTMENTS.length);
  assert.equal(revCodes.size, DEFAULT_REVENUE_CODES.length);
  assert.equal(new Set(DEFAULT_TAXES.map((t) => t.key)).size, DEFAULT_TAXES.length);
  assert.equal(new Set(DEFAULT_PRODUCTS.map((p) => p.code)).size, DEFAULT_PRODUCTS.length);
});

test("every revenue code references an existing department and tax", () => {
  for (const rc of DEFAULT_REVENUE_CODES) {
    assert.ok(deptCodes.has(rc.departmentCode), `revenue code ${rc.code} → unknown department ${rc.departmentCode}`);
    assert.ok(taxKeys.has(rc.taxKey), `revenue code ${rc.code} → unknown tax ${rc.taxKey}`);
  }
});

test("every product references an existing department, revenue code and tax", () => {
  for (const p of DEFAULT_PRODUCTS) {
    assert.ok(deptCodes.has(p.departmentCode), `product ${p.code} → unknown department ${p.departmentCode}`);
    assert.ok(revCodes.has(p.revenueCode), `product ${p.code} → unknown revenue code ${p.revenueCode}`);
    assert.ok(taxKeys.has(p.taxKey), `product ${p.code} → unknown tax ${p.taxKey}`);
    assert.ok(p.price_gross_cents >= 0, `product ${p.code} has negative price`);
  }
});

test("every POS outlet references an existing department and revenue code", () => {
  for (const o of DEFAULT_POS_OUTLETS) {
    assert.ok(deptCodes.has(o.departmentCode), `outlet ${o.code} → unknown department ${o.departmentCode}`);
    assert.ok(revCodes.has(o.revenueCode), `outlet ${o.code} → unknown revenue code ${o.revenueCode}`);
  }
});

test("the standard 20% rate precedes the 0% rate so the 'other' fallback resolves to 20%", () => {
  const otherRates = DEFAULT_TAXES.filter((t) => t.kind === "other");
  assert.equal(otherRates[0]?.rate_percent, 20);
});

test("exactly one default rate type is marked as default", () => {
  assert.equal(DEFAULT_RATE_TYPES.filter((r) => r.is_default).length, 1);
});

test("room type and rate plan codes are unique", () => {
  assert.equal(new Set(DEFAULT_ROOM_TYPES.map((r) => r.code)).size, DEFAULT_ROOM_TYPES.length);
  assert.equal(new Set(DEFAULT_RATE_PLANS.map((r) => r.code)).size, DEFAULT_RATE_PLANS.length);
  assert.equal(new Set(DEFAULT_AGE_BANDS.map((b) => b.name)).size, DEFAULT_AGE_BANDS.length);
});

test("every rate plan meal plan references an existing board type", () => {
  const boardCodes = new Set(DEFAULT_BOARD_TYPES.map((b) => b.code));
  for (const plan of DEFAULT_RATE_PLANS) {
    assert.ok(boardCodes.has(plan.meal_plan), `rate plan ${plan.code} → unknown board type ${plan.meal_plan}`);
  }
});

test("room type capacities are consistent", () => {
  for (const rt of DEFAULT_ROOM_TYPES) {
    assert.ok(rt.standard_occupancy > 0, `${rt.code} standard occupancy must be positive`);
    assert.ok(rt.max_adults > 0, `${rt.code} max adults must be positive`);
    assert.ok(rt.max_children >= 0 && rt.max_infants >= 0, `${rt.code} child/infant capacity must not be negative`);
    assert.ok(rt.max_total >= rt.standard_occupancy, `${rt.code} max total below standard occupancy`);
    assert.ok(rt.max_total >= rt.max_adults, `${rt.code} max total below max adults`);
  }
});

test("age bands cover ages 0–99 without gaps or overlaps", () => {
  const sorted = [...DEFAULT_AGE_BANDS].sort((a, b) => a.min_age - b.min_age);
  assert.equal(sorted[0]?.min_age, 0);
  assert.equal(sorted[sorted.length - 1]?.max_age, 99);
  for (let i = 1; i < sorted.length; i++) {
    assert.equal(sorted[i].min_age, sorted[i - 1].max_age + 1, `gap/overlap between ${sorted[i - 1].name} and ${sorted[i].name}`);
  }
  const adults = DEFAULT_AGE_BANDS.filter((b) => b.counts_as_adult);
  assert.equal(adults.length, 1, "exactly one band counts as adult");
});

test("the Austria pack bundles every definition set with Austrian system defaults", () => {
  assert.equal(AUSTRIA_DEFAULTS.country, "AT");
  assert.equal(AUSTRIA_DEFAULTS.currency, "EUR");
  assert.equal(AUSTRIA_DEFAULTS.timezone, "Europe/Vienna");
  assert.ok(AUSTRIA_DEFAULTS.taxes.length > 0 && AUSTRIA_DEFAULTS.departments.length > 0);
  assert.ok(AUSTRIA_DEFAULTS.revenueCodes.length > 0 && AUSTRIA_DEFAULTS.products.length > 0);
  assert.ok(AUSTRIA_DEFAULTS.roomTypes.length > 0 && AUSTRIA_DEFAULTS.ageBands.length > 0 && AUSTRIA_DEFAULTS.ratePlans.length > 0);
  assert.ok(AUSTRIA_DEFAULTS.paymentMethods.length > 0 && AUSTRIA_DEFAULTS.currencies.length > 0 && AUSTRIA_DEFAULTS.boardTypes.length > 0);
  // Austrian USt structure: 10% accommodation, 20% standard, city tax present.
  assert.ok(AUSTRIA_DEFAULTS.taxes.some((t) => t.kind === "accommodation" && t.rate_percent === 10));
  assert.ok(AUSTRIA_DEFAULTS.taxes.some((t) => t.kind === "other" && t.rate_percent === 20));
  assert.ok(AUSTRIA_DEFAULTS.taxes.some((t) => t.kind === "city_tax"));
});

test("country resolution returns the Austria pack for AT and as fallback", () => {
  assert.equal(getCountryDefaults("AT"), AUSTRIA_DEFAULTS);
  assert.equal(getCountryDefaults("at"), AUSTRIA_DEFAULTS);
  assert.equal(getCountryDefaults(null), AUSTRIA_DEFAULTS);
  assert.equal(getCountryDefaults(undefined), AUSTRIA_DEFAULTS);
});

test("classification defaults have unique codes and valid references/enums", () => {
  const groupNames = new Set(DEFAULT_SEGMENT_GROUPS.map((g) => g.name));
  assert.equal(new Set(DEFAULT_MARKETS.map((m) => m.code)).size, DEFAULT_MARKETS.length);
  assert.equal(new Set(DEFAULT_SEGMENTS.map((s) => s.code)).size, DEFAULT_SEGMENTS.length);
  assert.equal(new Set(DEFAULT_SOURCE_CODES.map((s) => s.code)).size, DEFAULT_SOURCE_CODES.length);
  assert.equal(new Set(DEFAULT_REASONS.map((r) => r.code)).size, DEFAULT_REASONS.length);
  assert.equal(new Set(DEFAULT_CANCELLATION_RULES.map((c) => c.code)).size, DEFAULT_CANCELLATION_RULES.length);
  assert.equal(new Set(DEFAULT_SEGMENT_GROUPS.map((g) => g.name)).size, DEFAULT_SEGMENT_GROUPS.length);
  for (const s of DEFAULT_SEGMENTS) {
    assert.ok(groupNames.has(s.groupName), `segment ${s.code} → unknown group ${s.groupName}`);
  }
  const categories = new Set(["direct", "agency", "ota", "walk_in", "corporate", "other"]);
  for (const s of DEFAULT_SOURCE_CODES) assert.ok(categories.has(s.category), `source ${s.code} bad category`);
  const reasonTypes = new Set(["cancellation", "room_change", "upgrade", "downgrade", "late_checkout", "early_checkout", "no_show", "queue", "discount", "other"]);
  for (const r of DEFAULT_REASONS) assert.ok(reasonTypes.has(r.reason_type), `reason ${r.code} bad type`);
  const penaltyTypes = new Set(["none", "first_night", "percentage", "full", "fixed"]);
  for (const c of DEFAULT_CANCELLATION_RULES) {
    assert.ok(penaltyTypes.has(c.penalty_type), `rule ${c.code} bad penalty type`);
    assert.ok(c.days_before_arrival === null || c.days_before_arrival >= 0, `rule ${c.code} negative days`);
  }
  // Pack exposes the classification sets to the seeder.
  assert.ok(AUSTRIA_DEFAULTS.markets.length > 0 && AUSTRIA_DEFAULTS.segments.length > 0 && AUSTRIA_DEFAULTS.reasons.length > 0);
});
