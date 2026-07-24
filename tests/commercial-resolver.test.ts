import test from "node:test";
import assert from "node:assert/strict";
import { resolveCommercialCandidate, contractApplies } from "../lib/commercial-pricing/resolver";
import {
  calculateCommercialQuote,
  calculateContractNight,
  occupancyBase,
  selectPeriodForDate,
} from "../lib/commercial-pricing/night-calc";
import {
  classifyContractChildren,
  resolveChildRule,
  childChargeCents,
} from "../lib/commercial-pricing/child-matrix";
import { resolveExchangeRate, convertCents } from "../lib/commercial-pricing/currency";
import { isCommercialPricingError } from "../lib/commercial-pricing/errors";
import type { AgeBand, TaxRule } from "../lib/rate-engine/types";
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
  return {
    contracts: [], periods: [], childRules: [], ageBands: AGE_BANDS,
    ratePlans: [], ratePlanAgencies: [],
    ...over,
  };
}

// ── candidate resolution ────────────────────────────────────────────────────

test("more specific contract outranks a wildcard contract (tier 3)", () => {
  const specific = contract({ id: "spec", contractCode: "SPEC", marketId: "M1" });
  const wildcard = contract({ id: "wild", contractCode: "WILD", marketId: null });
  const res = resolveCommercialCandidate(input({ marketId: "M1" }), data({ contracts: [wildcard, specific] }));
  assert.equal(res.kind, "contract");
  if (res.kind === "contract") {
    assert.equal(res.contract.id, "spec");
    assert.equal(res.tier, 3);
    assert.equal(res.reason, "agency_linked_contract");
  }
});

test("two equal-specificity equal-priority contracts produce a conflict (no arbitrary pick)", () => {
  const a = contract({ id: "a", contractCode: "A", marketId: null, priority: 10 });
  const b = contract({ id: "b", contractCode: "B", marketId: null, priority: 10 });
  const res = resolveCommercialCandidate(input(), data({ contracts: [a, b] }));
  assert.equal(res.kind, "conflict");
  if (res.kind === "conflict") assert.deepEqual(res.contracts.map((c) => c.id).sort(), ["a", "b"]);
});

test("higher priority breaks a specificity tie without a conflict", () => {
  const a = contract({ id: "a", contractCode: "A", marketId: null, priority: 10 });
  const b = contract({ id: "b", contractCode: "B", marketId: null, priority: 50 });
  const res = resolveCommercialCandidate(input(), data({ contracts: [a, b] }));
  assert.equal(res.kind, "contract");
  if (res.kind === "contract") assert.equal(res.contract.id, "b");
});

test("agency default contract wins at tier 2 over a more specific alternative", () => {
  const specific = contract({ id: "spec", contractCode: "SPEC", marketId: "M1" });
  const def = contract({ id: "def", contractCode: "DEF", marketId: null });
  const res = resolveCommercialCandidate(
    input({ marketId: "M1" }),
    data({ contracts: [specific, def], agencyDefaults: { agencyId: "AG", defaultContractId: "def" } }),
  );
  assert.equal(res.kind, "contract");
  if (res.kind === "contract") {
    assert.equal(res.contract.id, "def");
    assert.equal(res.tier, 2);
    assert.equal(res.reason, "agency_default_contract");
  }
});

test("explicit valid contract wins at tier 1", () => {
  const a = contract({ id: "a", contractCode: "A", marketId: "M1" });
  const b = contract({ id: "b", contractCode: "B", marketId: null });
  const res = resolveCommercialCandidate(input({ marketId: "M1", explicitContractId: "b" }), data({ contracts: [a, b] }));
  assert.equal(res.kind, "contract");
  if (res.kind === "contract") { assert.equal(res.contract.id, "b"); assert.equal(res.tier, 1); }
});

test("no agency → generic public plan (tier 5)", () => {
  const res = resolveCommercialCandidate(input({ agencyId: null }), data({ ratePlans: [plan({ id: "PUB", code: "PUB" })] }));
  assert.equal(res.kind, "rate_plan");
  if (res.kind === "rate_plan") { assert.equal(res.ratePlan.id, "PUB"); assert.equal(res.reason, "generic_public_plan"); }
});

test("agency-private plan never leaks to public (no agency → no_price)", () => {
  const privatePlan = plan({ id: "PRV", code: "PRV", b2cVisible: false });
  const link: RatePlanAgencyLink = { ratePlanId: "PRV", agencyId: "AG", isDefault: true, priority: 100, active: true };
  const res = resolveCommercialCandidate(input({ agencyId: null }), data({ ratePlans: [privatePlan], ratePlanAgencies: [link] }));
  assert.equal(res.kind, "no_price");
});

test("agency-linked price code without a contract resolves at tier 4", () => {
  const linkedPlan = plan({ id: "APLAN", code: "APLAN", b2cVisible: false });
  const link: RatePlanAgencyLink = { ratePlanId: "APLAN", agencyId: "AG", isDefault: true, priority: 100, active: true };
  const res = resolveCommercialCandidate(input(), data({ ratePlans: [linkedPlan], ratePlanAgencies: [link] }));
  assert.equal(res.kind, "rate_plan");
  if (res.kind === "rate_plan") { assert.equal(res.ratePlan.id, "APLAN"); assert.equal(res.tier, 4); }
});

// ── validity ────────────────────────────────────────────────────────────────

test("a contract whose stay window excludes the stay is not applicable", () => {
  const c = contract({ stayStart: "2026-01-01", stayEnd: "2026-06-30" }); // stay is in July
  assert.equal(contractApplies(c, input()), false);
});

test("a contract whose sales window has closed is not applicable", () => {
  const c = contract({ salesStart: "2026-01-01", salesEnd: "2026-05-01" }); // request 2026-06-01
  assert.equal(contractApplies(c, input()), false);
});

test("nationality restriction excludes a mismatched request", () => {
  const c = contract({ nationality: "DE" });
  assert.equal(contractApplies(c, input({ nationality: "TR" })), false);
  assert.equal(contractApplies(c, input({ nationality: "DE" })), true);
});

// ── period selection scopes ─────────────────────────────────────────────────

test("board-specific period outranks a wildcard period for the same date", () => {
  const wildcard = period({ id: "w", boardTypeId: null, doubleCents: 10000 });
  const boarded = period({ id: "b", boardTypeId: "BB", doubleCents: 12000 });
  const chosen = selectPeriodForDate([wildcard, boarded], contract(), "2026-07-01", input({ boardTypeId: "BB" }));
  assert.equal(chosen?.id, "b");
});

test("overlapping equal-priority equal-specificity periods raise a pricing conflict", () => {
  const a = period({ id: "a", priority: 10 });
  const b = period({ id: "b", priority: 10 });
  try {
    selectPeriodForDate([a, b], contract(), "2026-07-01", input());
    assert.fail("expected conflict");
  } catch (err) {
    assert.ok(isCommercialPricingError(err));
    if (isCommercialPricingError(err)) assert.equal(err.code, "pricing_conflict");
  }
});

// ── occupancy ────────────────────────────────────────────────────────────────

test("occupancy scenarios map single/double/triple/quad + extra adult", () => {
  const p = period();
  assert.deepEqual(occupancyBase(p, 1), { baseCents: 8000, extraAdultCents: 0, scenario: "single" });
  assert.deepEqual(occupancyBase(p, 2), { baseCents: 10000, extraAdultCents: 0, scenario: "double" });
  assert.deepEqual(occupancyBase(p, 3), { baseCents: 13500, extraAdultCents: 0, scenario: "triple" });
  assert.deepEqual(occupancyBase(p, 4), { baseCents: 16000, extraAdultCents: 0, scenario: "quad" });
  assert.deepEqual(occupancyBase(p, 6), { baseCents: 16000, extraAdultCents: 6000, scenario: "quad+2" });
});

// ── child matrix ─────────────────────────────────────────────────────────────

test("children are classified into age band + ordinal, oldest first when sorted", () => {
  const classified = classifyContractChildren(AGE_BANDS, [4, 15, 1], { sortByAge: true });
  assert.deepEqual(classified.map((c) => [c.age, c.ordinal, c.ageBand.id]), [
    [15, 1, "tee"],
    [4, 2, "chi"],
    [1, 3, "inf"],
  ]);
});

test("unknown child age (no matching band) throws", () => {
  assert.throws(() => classifyContractChildren(AGE_BANDS, [200]), /No age band/);
});

test("first child free, later children charged (ordinal rules)", () => {
  const rules: ContractChildRule[] = [
    { id: "first", contractId: "c1", ageBandId: "chi", childOrdinalFrom: 1, childOrdinalTo: 1, pricingKind: "free", valueCents: 0, percentage: 0, appliesPer: "night", priority: 10, active: true },
    { id: "rest", contractId: "c1", ageBandId: "chi", childOrdinalFrom: 2, childOrdinalTo: null, pricingKind: "fixed", valueCents: 2500, percentage: 0, appliesPer: "night", priority: 10, active: true },
  ];
  const [c1, c2] = classifyContractChildren(AGE_BANDS, [5, 7]);
  const r1 = resolveChildRule(rules, c1, { adults: 2 });
  const r2 = resolveChildRule(rules, c2, { adults: 2 });
  assert.equal(r1?.id, "first");
  assert.equal(r2?.id, "rest");
  assert.equal(childChargeCents(r1, { baseCents: 10000, adultUnitCents: 3000 }), 0);
  assert.equal(childChargeCents(r2, { baseCents: 10000, adultUnitCents: 3000 }), 2500);
});

test("single-adult-plus-child rule only applies with exactly one adult", () => {
  const rules: ContractChildRule[] = [
    { id: "sac", contractId: "c1", ageBandId: "chi", singleAdultContext: true, pricingKind: "percent_of_adult", valueCents: 0, percentage: 50, appliesPer: "night", priority: 20, active: true },
    { id: "std", contractId: "c1", ageBandId: "chi", pricingKind: "fixed", valueCents: 2000, percentage: 0, appliesPer: "night", priority: 10, active: true },
  ];
  const [c] = classifyContractChildren(AGE_BANDS, [6]);
  assert.equal(resolveChildRule(rules, c, { adults: 1 })?.id, "sac");
  assert.equal(resolveChildRule(rules, c, { adults: 2 })?.id, "std");
});

test("percent_of_base and percent_of_adult compute against the right reference", () => {
  const base = { id: "b", contractId: "c1", ageBandId: "chi", pricingKind: "percent_of_base" as const, valueCents: 0, percentage: 50, appliesPer: "night" as const, priority: 10, active: true };
  const adult = { ...base, pricingKind: "percent_of_adult" as const, percentage: 50 };
  assert.equal(childChargeCents(base, { baseCents: 10000, adultUnitCents: 3000 }), 5000);
  assert.equal(childChargeCents(adult, { baseCents: 10000, adultUnitCents: 3000 }), 1500);
});

// ── currency ─────────────────────────────────────────────────────────────────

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

test("same-currency conversion is always rate 1", () => {
  const r = resolveExchangeRate(input({ hotelCurrency: "EUR" }), { foreignCurrency: "EUR", rateType: "booking_date" });
  assert.equal(r?.rate, 1);
});

test("missing exchange rate returns null (caller raises currency_invalid)", () => {
  const r = resolveExchangeRate(input({ hotelCurrency: "TRY" }), { foreignCurrency: "EUR", rateType: "booking_date", rates: [] });
  assert.equal(r, null);
});

test("cents conversion rounds half-up deterministically", () => {
  assert.equal(convertCents(10000, 1.23455), 12346);
  assert.equal(convertCents(10000, 1), 10000);
});

// ── end-to-end quote + trace ─────────────────────────────────────────────────

test("contract quote prices every night with an explainable trace", () => {
  const rules: ContractChildRule[] = [
    { id: "child-fixed", contractId: "c1", ageBandId: "chi", pricingKind: "fixed", valueCents: 2500, percentage: 0, appliesPer: "night", priority: 10, active: true },
  ];
  const taxRules: TaxRule[] = [
    { id: "vat", name: "VAT", tax_type: "PERCENTAGE", value: 10, applies_to: "TOTAL", min_age: null, max_age: null, included_in_price: false, active: true },
  ];
  const res = calculateCommercialQuote(
    input({ adults: 2, childAges: [6] }),
    data({ contracts: [contract()], periods: [period()], childRules: rules, taxRules }),
  );
  assert.equal(res.available, true);
  assert.equal(res.nights.length, 2);
  // double base 10000 + child 2500 = 12500 net; +10% tax = 1250 → 13750 per night
  assert.equal(res.nights[0].foreignFinalCents, 13750);
  assert.equal(res.totalForeignCents, 27500);
  assert.equal(res.trace.contractId, "c1");
  assert.equal(res.trace.reason, "agency_linked_contract");
  assert.equal(res.nights[0].childClassifications[0].ageBand, "Child");
  assert.equal(res.nights[0].childClassifications[0].chargeCents, 2500);
});

test("conflict quote is unavailable and surfaces both candidates", () => {
  const a = contract({ id: "a", contractCode: "A", marketId: null });
  const b = contract({ id: "b", contractCode: "B", marketId: null });
  const res = calculateCommercialQuote(input(), data({ contracts: [a, b], periods: [period()] }));
  assert.equal(res.available, false);
  assert.equal(res.candidate.kind, "conflict");
  assert.equal(res.restrictions[0].code, "PRICING_CONFLICT");
});

test("commission is computed and traced without inflating the guest total", () => {
  const res = calculateCommercialQuote(
    input({ adults: 2 }),
    data({ contracts: [contract({ commissionType: "percent", commissionValue: 10 })], periods: [period()] }),
  );
  // guest total = 2 nights * double 10000 = 20000; commission = 10% of accommodation
  assert.equal(res.totalForeignCents, 20000);
  assert.equal(res.commissionForeignCents, 2000);
});

test("currency conversion snapshots foreign + local totals", () => {
  const rates = [{ fromCurrency: "EUR", toCurrency: "TRY", rate: 35, rateDate: "2026-06-01" }];
  const res = calculateCommercialQuote(
    input({ adults: 2, hotelCurrency: "TRY" }),
    data({ contracts: [contract({ currency: "EUR" })], periods: [period()], exchangeRates: rates }),
  );
  assert.equal(res.currency, "EUR");
  assert.equal(res.hotelCurrency, "TRY");
  assert.equal(res.exchangeRate, 35);
  assert.equal(res.totalForeignCents, 20000);
  assert.equal(res.totalLocalCents, 700000);
});

test("calculateContractNight emits per-child classification detail", () => {
  const rules: ContractChildRule[] = [
    { id: "r", contractId: "c1", ageBandId: "chi", pricingKind: "percent_of_base", valueCents: 0, percentage: 50, appliesPer: "night", priority: 10, active: true },
  ];
  const night = calculateContractNight({
    date: "2026-07-01", isFirstNight: true, contract: contract(), period: period(), adults: 2,
    children: classifyContractChildren(AGE_BANDS, [6]), childRules: rules, input: input(), exchangeRate: 1,
  });
  assert.equal(night.childClassifications[0].pricingKind, "percent_of_base");
  assert.equal(night.childClassifications[0].chargeCents, 5000); // 50% of 10000 double base
  assert.equal(night.foreignFinalCents, 15000);
});
