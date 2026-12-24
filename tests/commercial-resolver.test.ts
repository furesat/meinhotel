import test from "node:test";
import assert from "node:assert/strict";
import { resolveCommercialCandidate, contractApplies } from "../lib/commercial-pricing/resolver";
import {
  calculateCommercialQuote,
  onlyLacksPrice,
  calculateContractNight,
  resolveOccupancyPrice,
  selectPeriodForDate,
  evaluateContractRestrictions,
} from "../lib/commercial-pricing/night-calc";
import {
  classifyContractChildren,
  resolveChildRule,
  childChargeCents,
} from "../lib/commercial-pricing/child-matrix";
import { resolveExchangeRate, convertCents } from "../lib/commercial-pricing/currency";
import { isCommercialPricingError } from "../lib/commercial-pricing/errors";
import type { AgeBand, RateCalendarRow, RatePlan as EngineRatePlan, RoomType as EngineRoomType, TaxRule } from "../lib/rate-engine/types";
import type {
  CommercialContract,
  CommercialRatePlan,
  CommercialResolverData,
  CommercialResolverInput,
  ContractChildRule,
  ContractRatePeriod,
  RatePlanAgencyLink,
} from "../lib/commercial-pricing/types";

const AGE_BANDS: AgeBand[] = [
  { id: "inf", name: "Infant", min_age: 0, max_age: 2, guest_type: "infant", counts_as_occupant: false, counts_as_adult: false, sort_order: 1 },
  { id: "chi", name: "Child", min_age: 3, max_age: 12, guest_type: "child", counts_as_occupant: true, counts_as_adult: false, sort_order: 2 },
  { id: "tee", name: "Teen", min_age: 13, max_age: 17, guest_type: "teen", counts_as_occupant: true, counts_as_adult: false, sort_order: 3 },
  { id: "adu", name: "Adult", min_age: 18, max_age: 99, guest_type: "adult", counts_as_occupant: true, counts_as_adult: true, sort_order: 4 },
];

function contract(over: Partial<CommercialContract> = {}): CommercialContract {
  return {
    id: "c1", hotelId: "h", agencyId: "AG", contractCode: "C1", ratePlanId: "RP",
    currency: "EUR", status: "active", priority: 10,
    stayStart: "2026-01-01", stayEnd: "2026-12-31",
    salesStart: "2026-01-01", salesEnd: "2026-12-31",
    ...over,
  };
}

function period(over: Partial<ContractRatePeriod> = {}): ContractRatePeriod {
  return {
    id: "p1", contractId: "c1", ratePlanId: "RP", roomTypeId: "RT",
    stayStart: "2026-01-01", stayEnd: "2026-12-31", currency: "EUR", priority: 10,
    approvalStatus: "active",
    singleCents: 8000, doubleCents: 10000, tripleCents: 13500, quadCents: 16000,
    extraBedCents: 2000, extraAdultCents: 3000,
    ...over,
  };
}

function plan(over: Partial<CommercialRatePlan> = {}): CommercialRatePlan {
  return { id: "RP", hotelId: "h", code: "BAR", currency: "EUR", priceSource: "hotel_daily", active: true, b2cVisible: true, b2bVisible: true, ...over };
}

function input(over: Partial<CommercialResolverInput> = {}): CommercialResolverInput {
  return {
    hotelId: "h", requestDate: "2026-06-01", checkIn: "2026-07-01", checkOut: "2026-07-03",
    roomTypeId: "RT", adults: 2, childAges: [], agencyId: "AG", hotelCurrency: "EUR",
    ...over,
  };
}

function data(over: Partial<CommercialResolverData> = {}): CommercialResolverData {
  return { contracts: [], periods: [], childRules: [], ageBands: AGE_BANDS, ratePlans: [plan()], ratePlanAgencies: [], ...over };
}

function childRule(over: Partial<ContractChildRule> = {}): ContractChildRule {
  return { id: "cr", contractId: "c1", ageBandId: "chi", pricingKind: "fixed", valueCents: 2500, percentage: 0, appliesPer: "night", priority: 10, active: true, ...over };
}

// ── candidate resolution ────────────────────────────────────────────────────

test("more specific contract outranks a wildcard contract (tier 3)", () => {
  const specific = contract({ id: "spec", contractCode: "SPEC", marketId: "M1" });
  const wildcard = contract({ id: "wild", contractCode: "WILD", marketId: null });
  const res = resolveCommercialCandidate(input({ marketId: "M1" }), data({ contracts: [wildcard, specific] }));
  assert.equal(res.kind, "contract");
  if (res.kind === "contract") { assert.equal(res.contract.id, "spec"); assert.equal(res.tier, 3); }
});

test("equal specificity + priority yields a conflict (no arbitrary pick)", () => {
  const a = contract({ id: "a", contractCode: "A", marketId: null, priority: 10 });
  const b = contract({ id: "b", contractCode: "B", marketId: null, priority: 10 });
  const res = resolveCommercialCandidate(input(), data({ contracts: [a, b] }));
  assert.equal(res.kind, "conflict");
});

test("agency default contract wins at tier 2", () => {
  const specific = contract({ id: "spec", contractCode: "SPEC", marketId: "M1" });
  const def = contract({ id: "def", contractCode: "DEF", marketId: null });
  const res = resolveCommercialCandidate(input({ marketId: "M1" }), data({ contracts: [specific, def], agencyDefaults: { agencyId: "AG", defaultContractId: "def" } }));
  assert.equal(res.kind, "contract");
  if (res.kind === "contract") { assert.equal(res.contract.id, "def"); assert.equal(res.tier, 2); }
});

test("no agency → generic public plan (tier 5)", () => {
  const res = resolveCommercialCandidate(input({ agencyId: null }), data({ ratePlans: [plan({ id: "PUB", code: "PUB" })] }));
  assert.equal(res.kind, "rate_plan");
  if (res.kind === "rate_plan") assert.equal(res.reason, "generic_public_plan");
});

test("agency-private plan never leaks to public (no agency → no_price)", () => {
  const privatePlan = plan({ id: "PRV", code: "PRV", b2cVisible: false });
  const link: RatePlanAgencyLink = { ratePlanId: "PRV", agencyId: "AG", isDefault: true, priority: 100, active: true };
  const res = resolveCommercialCandidate(input({ agencyId: null }), data({ ratePlans: [privatePlan], ratePlanAgencies: [link] }));
  assert.equal(res.kind, "no_price");
});

// ── item 9: explicit selection stops, never falls through ────────────────────

test("an invalid explicit contract STOPS pricing (invalid_selection, not fallthrough)", () => {
  const other = contract({ id: "other", contractCode: "OTHER" });
  const res = resolveCommercialCandidate(input({ explicitContractId: "missing" }), data({ contracts: [other] }));
  assert.equal(res.kind, "invalid_selection");
  if (res.kind === "invalid_selection") assert.equal(res.selection, "contract");
});

test("an out-of-date explicit contract STOPS pricing", () => {
  const c = contract({ id: "c1", stayStart: "2026-01-01", stayEnd: "2026-06-30" }); // stay is July
  const res = resolveCommercialCandidate(input({ explicitContractId: "c1" }), data({ contracts: [c] }));
  assert.equal(res.kind, "invalid_selection");
});

test("an invalid explicit price code STOPS pricing", () => {
  const res = resolveCommercialCandidate(input({ agencyId: null, explicitRatePlanId: "nope" }), data({ ratePlans: [plan()] }));
  assert.equal(res.kind, "invalid_selection");
  if (res.kind === "invalid_selection") assert.equal(res.selection, "rate_plan");
});

test("a valid explicit price code resolves at tier 1", () => {
  const res = resolveCommercialCandidate(input({ agencyId: null, explicitRatePlanId: "RP" }), data({ ratePlans: [plan()] }));
  assert.equal(res.kind, "rate_plan");
  if (res.kind === "rate_plan") { assert.equal(res.reason, "explicit_rate_plan"); assert.equal(res.tier, 1); }
});

test("calculateCommercialQuote throws on an invalid explicit contract", () => {
  try {
    calculateCommercialQuote(input({ explicitContractId: "x" }), data({ contracts: [contract({ id: "c1" })], periods: [period()] }));
    assert.fail("expected throw");
  } catch (e) {
    assert.ok(isCommercialPricingError(e));
    if (isCommercialPricingError(e)) assert.equal(e.code, "explicit_contract_invalid");
  }
});

// ── validity ────────────────────────────────────────────────────────────────

test("contract stay/sales/nationality validity gates applicability", () => {
  assert.equal(contractApplies(contract({ stayEnd: "2026-06-30" }), input()), false);
  assert.equal(contractApplies(contract({ salesEnd: "2026-05-01" }), input()), false);
  assert.equal(contractApplies(contract({ nationality: "DE" }), input({ nationality: "TR" })), false);
});

// ── item 8: period hard scope + consistency ──────────────────────────────────

test("a board-scoped period does NOT match when the request omits board", () => {
  const boarded = period({ id: "b", boardTypeId: "BB" });
  const chosen = selectPeriodForDate([boarded], contract(), "2026-07-01", input({ boardTypeId: null }));
  assert.equal(chosen, null);
});

test("board-specific period outranks a wildcard when the request has that board", () => {
  const wildcard = period({ id: "w", boardTypeId: null });
  const boarded = period({ id: "b", boardTypeId: "BB" });
  const chosen = selectPeriodForDate([wildcard, boarded], contract(), "2026-07-01", input({ boardTypeId: "BB" }));
  assert.equal(chosen?.id, "b");
});

test("a period whose rate plan conflicts with the contract is rejected", () => {
  const bad = period({ id: "bad", ratePlanId: "OTHER" });
  assert.equal(selectPeriodForDate([bad], contract({ ratePlanId: "RP" }), "2026-07-01", input()), null);
});

test("a period whose currency mismatches the contract is rejected", () => {
  const bad = period({ id: "bad", currency: "USD" });
  assert.equal(selectPeriodForDate([bad], contract({ currency: "EUR" }), "2026-07-01", input()), null);
});

test("a draft period is never selected for automatic pricing", () => {
  const draft = period({ id: "d", approvalStatus: "draft" });
  assert.equal(selectPeriodForDate([draft], contract(), "2026-07-01", input()), null);
});

test("overlapping equal-priority equal-specificity periods raise a conflict", () => {
  const a = period({ id: "a", priority: 10 });
  const b = period({ id: "b", priority: 10 });
  try {
    selectPeriodForDate([a, b], contract(), "2026-07-01", input());
    assert.fail("expected conflict");
  } catch (e) { assert.ok(isCommercialPricingError(e)); }
});

// ── item 7: occupancy nullable (missing vs authorized zero) ───────────────────

test("occupancy scenarios map single/double/triple/quad + extra adult", () => {
  const p = period();
  assert.equal(resolveOccupancyPrice(p, 1).baseCents, 8000);
  assert.equal(resolveOccupancyPrice(p, 2).baseCents, 10000);
  assert.equal(resolveOccupancyPrice(p, 3).baseCents, 13500);
  assert.equal(resolveOccupancyPrice(p, 4).baseCents, 16000);
  const six = resolveOccupancyPrice(p, 6);
  assert.equal(six.baseCents, 16000);
  assert.equal(six.extraAdultCents, 6000);
  assert.equal(six.scenario, "quad+2");
});

test("a missing (null) occupancy price is reported, not treated as zero", () => {
  const p = period({ doubleCents: null });
  assert.equal(resolveOccupancyPrice(p, 2).baseCents, null);
});

test("an unauthorized zero occupancy price is treated as missing", () => {
  const p = period({ doubleCents: 0, allowZeroPrice: false });
  assert.equal(resolveOccupancyPrice(p, 2).baseCents, null);
});

test("an explicitly authorized zero occupancy price is a legitimate free rate", () => {
  const p = period({ doubleCents: 0, allowZeroPrice: true });
  assert.equal(resolveOccupancyPrice(p, 2).baseCents, 0);
});

test("a quote with a missing occupancy rate is unavailable with a typed restriction", () => {
  const res = calculateCommercialQuote(input({ adults: 3 }), data({ contracts: [contract()], periods: [period({ tripleCents: null })] }));
  assert.equal(res.available, false);
  assert.ok(res.restrictions.some((r) => r.code === "OCCUPANCY_RATE_MISSING"));
});

test("extra adults require configured extra-adult pricing", () => {
  const res = calculateCommercialQuote(input({ adults: 5 }), data({ contracts: [contract()], periods: [period({ extraAdultCents: null })] }));
  assert.ok(res.restrictions.some((r) => r.code === "EXTRA_ADULT_RATE_MISSING"));
});

// ── item 6: child rule isolation / conflict / missing / applies_per ──────────

test("children are classified into age band + ordinal, oldest first when sorted", () => {
  const classified = classifyContractChildren(AGE_BANDS, [4, 15, 1], { sortByAge: true });
  assert.deepEqual(classified.map((c) => [c.age, c.ordinal, c.ageBand.id]), [[15, 1, "tee"], [4, 2, "chi"], [1, 3, "inf"]]);
});

test("unknown child age (no band) throws a typed error without leaking the age", () => {
  try {
    classifyContractChildren(AGE_BANDS, [200]);
    assert.fail("expected throw");
  } catch (e) {
    assert.ok(isCommercialPricingError(e), "typed CommercialPricingError");
    if (isCommercialPricingError(e)) {
      assert.equal(e.code, "child_band_missing");
      assert.doesNotMatch(e.message, /200/); // never exposes the raw age
    }
  }
});

test("a child rule from ANOTHER contract never applies", () => {
  const [c] = classifyContractChildren(AGE_BANDS, [6]);
  const foreign = childRule({ id: "foreign", contractId: "OTHER" });
  assert.equal(resolveChildRule([foreign], c, { contractId: "c1", adults: 2 }).status, "none");
});

test("a board-scoped child rule does NOT match when board context is absent", () => {
  const [c] = classifyContractChildren(AGE_BANDS, [6]);
  const scoped = childRule({ id: "b", boardTypeId: "BB" });
  assert.equal(resolveChildRule([scoped], c, { contractId: "c1", adults: 2, boardTypeId: null }).status, "none");
  assert.equal(resolveChildRule([scoped], c, { contractId: "c1", adults: 2, boardTypeId: "BB" }).status, "ok");
});

test("two equal-specificity equal-priority child rules are a conflict (no id tiebreak)", () => {
  const [c] = classifyContractChildren(AGE_BANDS, [6]);
  const a = childRule({ id: "a", priority: 10 });
  const b = childRule({ id: "b", priority: 10 });
  assert.equal(resolveChildRule([a, b], c, { contractId: "c1", adults: 2 }).status, "conflict");
});

test("a child with no applicable rule is a missing-rate restriction (never silently free)", () => {
  const res = calculateCommercialQuote(input({ adults: 2, childAges: [6] }), data({ contracts: [contract()], periods: [period()], childRules: [] }));
  assert.equal(res.available, false);
  assert.ok(res.restrictions.some((r) => r.code === "CHILD_RATE_MISSING"));
});

test("only an explicit free rule produces a free child", () => {
  const free = childRule({ id: "free", pricingKind: "free", valueCents: 0 });
  const res = calculateCommercialQuote(input({ adults: 2, childAges: [6] }), data({ contracts: [contract()], periods: [period()], childRules: [free] }));
  assert.equal(res.available, true);
  assert.equal(res.nights[0].childCents, 0);
  assert.equal(res.nights[0].childClassifications[0].pricingKind, "free");
});

test("first child free, later children fixed (ordinal rules)", () => {
  const rules: ContractChildRule[] = [
    childRule({ id: "first", pricingKind: "free", valueCents: 0, childOrdinalFrom: 1, childOrdinalTo: 1 }),
    childRule({ id: "rest", pricingKind: "fixed", valueCents: 2500, childOrdinalFrom: 2, childOrdinalTo: null }),
  ];
  const [c1, c2] = classifyContractChildren(AGE_BANDS, [5, 7]);
  assert.equal((resolveChildRule(rules, c1, { contractId: "c1", adults: 2 }) as { rule: ContractChildRule }).rule.id, "first");
  assert.equal((resolveChildRule(rules, c2, { contractId: "c1", adults: 2 }) as { rule: ContractChildRule }).rule.id, "rest");
});

test("single-adult-plus-child rule only applies with exactly one adult", () => {
  const rules: ContractChildRule[] = [
    childRule({ id: "sac", singleAdultContext: true, pricingKind: "percent_of_adult", percentage: 50, priority: 20 }),
    childRule({ id: "std", pricingKind: "fixed", valueCents: 2000, priority: 10 }),
  ];
  const [c] = classifyContractChildren(AGE_BANDS, [6]);
  assert.equal((resolveChildRule(rules, c, { contractId: "c1", adults: 1 }) as { rule: ContractChildRule }).rule.id, "sac");
  assert.equal((resolveChildRule(rules, c, { contractId: "c1", adults: 2 }) as { rule: ContractChildRule }).rule.id, "std");
});

test("percent_of_base and percent_of_adult use the right reference", () => {
  const base = childRule({ pricingKind: "percent_of_base", percentage: 50 });
  const adult = childRule({ pricingKind: "percent_of_adult", percentage: 50 });
  assert.equal(childChargeCents(base, { baseCents: 10000, adultUnitCents: 3000 }), 5000);
  assert.equal(childChargeCents(adult, { baseCents: 10000, adultUnitCents: 3000 }), 1500);
});

test("applies_per=night charges every night; applies_per=stay charges once", () => {
  const perNight = childRule({ id: "n", pricingKind: "fixed", valueCents: 2000, appliesPer: "night" });
  const nightly = calculateCommercialQuote(input({ adults: 2, childAges: [6] }), data({ contracts: [contract()], periods: [period()], childRules: [perNight] }));
  assert.deepEqual(nightly.nights.map((x) => x.childCents), [2000, 2000]);

  const perStay = childRule({ id: "s", pricingKind: "fixed", valueCents: 2000, appliesPer: "stay" });
  const once = calculateCommercialQuote(input({ adults: 2, childAges: [6] }), data({ contracts: [contract()], periods: [period()], childRules: [perStay] }));
  assert.deepEqual(once.nights.map((x) => x.childCents), [2000, 0]);
});

test("percentage per-stay child charge is applied once", () => {
  const perStay = childRule({ id: "sp", pricingKind: "percent_of_base", percentage: 50, appliesPer: "stay" });
  const res = calculateCommercialQuote(input({ adults: 2, childAges: [6] }), data({ contracts: [contract()], periods: [period()], childRules: [perStay] }));
  assert.deepEqual(res.nights.map((x) => x.childCents), [5000, 0]);
});

// ── item 11: currency ─────────────────────────────────────────────────────────

test("exchange rate resolves per policy: fixed, booking, check-in, business", () => {
  const rates = [
    { fromCurrency: "EUR", toCurrency: "TRY", rate: 35, rateDate: "2026-06-01" },
    { fromCurrency: "EUR", toCurrency: "TRY", rate: 37, rateDate: "2026-07-01" },
  ];
  const base = input({ hotelCurrency: "TRY", requestDate: "2026-06-15", checkIn: "2026-07-01", businessDate: "2026-06-20" });
  assert.equal(resolveExchangeRate(base, { foreignCurrency: "EUR", rateType: "fixed", fixedRate: 40 })?.rate, 40);
  assert.equal(resolveExchangeRate(base, { foreignCurrency: "EUR", rateType: "booking_date", rates })?.rate, 35);
  assert.equal(resolveExchangeRate(base, { foreignCurrency: "EUR", rateType: "check_in_date", rates })?.rate, 37);
  assert.equal(resolveExchangeRate(base, { foreignCurrency: "EUR", rateType: "business_date", rates })?.rate, 35);
});

test("a fixed exchange policy requires a positive fixed rate", () => {
  const r = resolveExchangeRate(input({ hotelCurrency: "TRY" }), { foreignCurrency: "EUR", rateType: "fixed", fixedRate: 0 });
  assert.equal(r, null);
});

test("cents conversion is decimal-exact (string or number), half-away-from-zero", () => {
  // Decimal-string rates parse digit-exactly (no rate*1e8 float pass-through).
  assert.equal(convertCents(1000, "0.1"), 100);
  assert.equal(convertCents(200, "1.005"), 201); // 201.0
  assert.equal(convertCents(10000, "55.8069"), 558069);
  assert.equal(convertCents(100000000, "1.00000001"), 100000001); // eight decimals
  // half-cent boundaries round away from zero
  assert.equal(convertCents(1, "0.5"), 1); // 0.5 → 1
  assert.equal(convertCents(3, "0.5"), 2); // 1.5 → 2
  // large but valid amount a naive float would drift on
  assert.equal(convertCents(999999999, "1.1"), 1099999999);
  // number rates use the shortest round-trip decimal (also exact for 1.005)
  assert.equal(convertCents(200, 1.005), 201);
  assert.equal(convertCents(10000, 1.23455), 12346); // 12345.5 → 12346
  assert.equal(convertCents(10000, 1), 10000);
});

test("the price code's exchange policy drives the contract conversion", () => {
  const rates = [{ fromCurrency: "EUR", toCurrency: "TRY", rate: 35, rateDate: "2026-06-01" }];
  const res = calculateCommercialQuote(
    input({ adults: 2, hotelCurrency: "TRY" }),
    data({ contracts: [contract({ currency: "EUR" })], periods: [period()], ratePlans: [plan({ currency: "EUR", exchangeRateType: "booking_date" })], exchangeRates: rates }),
  );
  assert.equal(res.exchangeRate, 35);
  assert.equal(res.totalForeignCents, 20000);
  assert.equal(res.totalLocalCents, 700000);
});

test("a fixed-rate price code with no configured rate raises currency_invalid", () => {
  try {
    calculateCommercialQuote(
      input({ adults: 2, hotelCurrency: "TRY" }),
      data({ contracts: [contract({ currency: "EUR" })], periods: [period()], ratePlans: [plan({ currency: "EUR", exchangeRateType: "fixed", fixedExchangeRate: null })] }),
    );
    assert.fail("expected throw");
  } catch (e) { assert.ok(isCommercialPricingError(e) && e.code === "currency_invalid"); }
});

// ── item 14: contract restrictions ────────────────────────────────────────────

test("stop-sell, min-stay, min-persons and release are explainable restrictions", () => {
  const stop = evaluateContractRestrictions(contract({ stopSell: true }), input());
  assert.ok(stop.some((r) => r.code === "STOP_SELL"));
  const minStay = evaluateContractRestrictions(contract({ minStay: 5 }), input()); // 2-night stay
  assert.ok(minStay.some((r) => r.code === "MIN_STAY"));
  const minPersons = evaluateContractRestrictions(contract({ minPersons: 4 }), input({ adults: 2 }));
  assert.ok(minPersons.some((r) => r.code === "MIN_PERSONS"));
  const release = evaluateContractRestrictions(contract({ releaseDays: 60 }), input({ requestDate: "2026-06-20", checkIn: "2026-07-01" }));
  assert.ok(release.some((r) => r.code === "RELEASE"));
});

test("an arrival-weekday restriction blocks a disallowed check-in", () => {
  // 2026-07-01 is a Wednesday (ISO 3). Allow only Saturday (bit 5) → blocked.
  const only_sat = 1 << (6 - 1);
  const r = evaluateContractRestrictions(contract({ arrivalWeekdays: only_sat }), input({ checkIn: "2026-07-01", checkOut: "2026-07-03" }));
  assert.ok(r.some((x) => x.code === "ARRIVAL_WEEKDAY"));
});

test("a contract restriction makes the whole quote unavailable", () => {
  const res = calculateCommercialQuote(input({ adults: 2 }), data({ contracts: [contract({ stopSell: true })], periods: [period()] }));
  assert.equal(res.available, false);
  assert.ok(res.restrictions.some((r) => r.code === "STOP_SELL"));
});

// ── item 10: rate-plan candidate is priced (not a fake zero) ──────────────────

const ENGINE_ROOM: EngineRoomType = { id: "RT", hotel_id: "h", name: "Std", standard_occupancy: 2, max_adults: 3, max_children: 2, max_total: 4, max_infants: 1, allows_extra_bed: true, extra_bed_price_cents: 2000 };
const ENGINE_PLAN: EngineRatePlan = { id: "PUB", hotel_id: "h", name: "BAR", code: "PUB", meal_plan: "RO", pricing_model: "PER_ROOM", is_refundable: true };
const CALENDAR: RateCalendarRow[] = [
  { id: "d1", date: "2026-07-01", base_price_cents: 12000, currency: "EUR", min_stay: null, max_stay: null, closed_to_arrival: false, closed_to_departure: false, stop_sell: false, priority: 10 },
  { id: "d2", date: "2026-07-02", base_price_cents: 12000, currency: "EUR", min_stay: null, max_stay: null, closed_to_arrival: false, closed_to_departure: false, stop_sell: false, priority: 10 },
];

test("a rate-plan candidate WITH rate-engine data yields a real available quote", () => {
  const res = calculateCommercialQuote(
    input({ agencyId: null }),
    data({ ratePlans: [plan({ id: "PUB", code: "PUB" })], rateEngineByPlanId: { PUB: { roomType: ENGINE_ROOM, ratePlan: ENGINE_PLAN, rateCalendar: CALENDAR } } }),
  );
  assert.equal(res.available, true);
  assert.equal(res.nights.length, 2);
  assert.equal(res.totalForeignCents, 24000);
});

test("a rate-plan candidate WITHOUT rate-engine data is NOT an available quote", () => {
  const res = calculateCommercialQuote(input({ agencyId: null }), data({ ratePlans: [plan({ id: "PUB", code: "PUB" })] }));
  assert.equal(res.available, false);
  assert.ok(res.restrictions.some((r) => r.code === "RATE_ENGINE_UNAVAILABLE"));
});

// item 8: the priced rate-plan candidate/trace preserves the REAL tier + reason.
const engineBag = (id: string) => ({ [id]: { roomType: { ...ENGINE_ROOM }, ratePlan: { ...ENGINE_PLAN, id }, rateCalendar: CALENDAR } });

test("rate-plan trace reason = generic_public_plan for a public plan", () => {
  const res = calculateCommercialQuote(input({ agencyId: null }), data({ ratePlans: [plan({ id: "PUB", code: "PUB" })], rateEngineByPlanId: engineBag("PUB") }));
  assert.equal(res.candidate.kind, "rate_plan");
  if (res.candidate.kind === "rate_plan") { assert.equal(res.candidate.reason, "generic_public_plan"); assert.equal(res.candidate.tier, 5); }
  assert.equal(res.trace.reason, "generic_public_plan");
});

test("rate-plan trace reason = agency_linked_rate_plan for an agency-linked plan", () => {
  const linked = plan({ id: "APLAN", code: "APLAN", b2cVisible: false });
  const link: RatePlanAgencyLink = { ratePlanId: "APLAN", agencyId: "AG", isDefault: true, priority: 100, active: true };
  const res = calculateCommercialQuote(input(), data({ ratePlans: [linked], ratePlanAgencies: [link], rateEngineByPlanId: engineBag("APLAN") }));
  assert.equal(res.candidate.kind, "rate_plan");
  if (res.candidate.kind === "rate_plan") { assert.equal(res.candidate.reason, "agency_linked_rate_plan"); assert.equal(res.candidate.tier, 4); }
  assert.equal(res.trace.reason, "agency_linked_rate_plan");
});

test("rate-plan trace reason = explicit_rate_plan for an explicit choice", () => {
  const res = calculateCommercialQuote(input({ agencyId: null, explicitRatePlanId: "PUB" }), data({ ratePlans: [plan({ id: "PUB", code: "PUB" })], rateEngineByPlanId: engineBag("PUB") }));
  assert.equal(res.candidate.kind, "rate_plan");
  if (res.candidate.kind === "rate_plan") { assert.equal(res.candidate.reason, "explicit_rate_plan"); assert.equal(res.candidate.tier, 1); }
  assert.equal(res.trace.reason, "explicit_rate_plan");
});

// ── item 10: contract applicability scopes (fail-closed) ──────────────────────

test("a market-include scope applies only to a matching market", () => {
  const scopes = [{ contractId: "c1", scopeType: "market" as const, refId: "M1", include: true }];
  const match = resolveCommercialCandidate(input({ marketId: "M1" }), data({ contracts: [contract()], contractScopes: scopes }));
  assert.equal(match.kind, "contract");
  const other = resolveCommercialCandidate(input({ marketId: "M2" }), data({ contracts: [contract()], contractScopes: scopes }));
  assert.equal(other.kind, "no_price");
});

test("a scoped contract FAILS CLOSED when the required dimension is missing", () => {
  const scopes = [{ contractId: "c1", scopeType: "market" as const, refId: "M1", include: true }];
  const res = resolveCommercialCandidate(input({ marketId: null }), data({ contracts: [contract()], contractScopes: scopes }));
  assert.equal(res.kind, "no_price");
});

test("a nationality-exclude scope rejects a matching nationality", () => {
  const scopes = [{ contractId: "c1", scopeType: "nationality" as const, refText: "RU", include: false }];
  const blocked = resolveCommercialCandidate(input({ nationality: "RU" }), data({ contracts: [contract()], contractScopes: scopes }));
  assert.equal(blocked.kind, "no_price");
  const allowed = resolveCommercialCandidate(input({ nationality: "DE" }), data({ contracts: [contract()], contractScopes: scopes }));
  assert.equal(allowed.kind, "contract");
});

// ── end-to-end contract quote + trace ─────────────────────────────────────────

test("contract quote prices every night with an explainable trace", () => {
  const taxRules: TaxRule[] = [{ id: "vat", name: "VAT", tax_type: "PERCENTAGE", value: 10, applies_to: "TOTAL", min_age: null, max_age: null, included_in_price: false, active: true }];
  const res = calculateCommercialQuote(
    input({ adults: 2, childAges: [6] }),
    data({ contracts: [contract()], periods: [period()], childRules: [childRule()], taxRules }),
  );
  assert.equal(res.available, true);
  assert.equal(res.nights[0].foreignFinalCents, 13750); // (10000+2500)*1.10
  assert.equal(res.totalForeignCents, 27500);
  assert.equal(res.trace.contractId, "c1");
  assert.equal(res.nights[0].childClassifications[0].chargeCents, 2500);
});

test("commission is computed and traced without inflating the guest total", () => {
  const res = calculateCommercialQuote(input({ adults: 2 }), data({ contracts: [contract({ commissionType: "percent", commissionValue: 10 })], periods: [period()] }));
  assert.equal(res.totalForeignCents, 20000);
  assert.equal(res.commissionForeignCents, 2000);
});

test("conflict quote is unavailable and surfaces the conflict", () => {
  const a = contract({ id: "a", contractCode: "A", marketId: null });
  const b = contract({ id: "b", contractCode: "B", marketId: null });
  const res = calculateCommercialQuote(input(), data({ contracts: [a, b], periods: [period()] }));
  assert.equal(res.available, false);
  assert.equal(res.candidate.kind, "conflict");
});

test("calculateContractNight emits per-child classification detail", () => {
  const night = calculateContractNight({
    date: "2026-07-01", isFirstNight: true, contract: contract(), period: period(), adults: 2,
    children: classifyContractChildren(AGE_BANDS, [6]), childRules: [childRule({ pricingKind: "percent_of_base", percentage: 50 })], input: input(), exchangeRate: 1,
  });
  assert.equal(night.childClassifications[0].pricingKind, "percent_of_base");
  assert.equal(night.childClassifications[0].chargeCents, 5000);
  assert.equal(night.foreignFinalCents, 15000);
});

test("without an explicit plan, the public plan that has daily rates prices the stay", () => {
  const plans = [plan({ id: "AAA", code: "AAA" }), plan({ id: "RO", code: "RO" })];
  const empty = { AAA: { roomType: ENGINE_ROOM, ratePlan: { ...ENGINE_PLAN, id: "AAA" }, rateCalendar: [] } };
  const res = calculateCommercialQuote(input({ agencyId: null }), data({ ratePlans: plans, rateEngineByPlanId: { ...empty, ...engineBag("RO") } }));
  assert.equal(res.available, true);
  assert.equal(res.trace.ratePlanId, "RO");
});

test("a missing daily rate is told apart from a stay the hotel forbids", () => {
  const quote = (rateCalendar: typeof CALENDAR) => calculateCommercialQuote(
    input({ agencyId: null }),
    data({ ratePlans: [plan({ id: "PUB", code: "PUB" })], rateEngineByPlanId: { PUB: { roomType: ENGINE_ROOM, ratePlan: ENGINE_PLAN, rateCalendar } } }),
  );
  assert.equal(onlyLacksPrice(quote([])), true);
  assert.equal(onlyLacksPrice(quote(CALENDAR)), false);
  assert.equal(onlyLacksPrice(quote(CALENDAR.map((row) => ({ ...row, stop_sell: true })))), false);
});
