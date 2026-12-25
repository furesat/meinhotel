import test from "node:test";
import assert from "node:assert/strict";
import { summarizePricingPreview } from "../lib/reservation-pricing/preview";
import type { CommercialQuoteResult, NightTrace } from "../lib/commercial-pricing/types";

// The preview roll-up: nightly amounts summed into adult/child/board/tax/
// commission totals, per-child rule lines aggregated by ordinal across the stay,
// and the selected agency/contract/price-code trace surfaced for the operator.

function night(over: Partial<NightTrace> = {}): NightTrace {
  return {
    date: "2026-06-01",
    periodId: "p-1",
    occupancyScenario: "double",
    baseCents: 10000,
    extraAdultCents: 0,
    extraBedCents: 0,
    childCents: 0,
    boardCents: 0,
    discountCents: 0,
    taxCents: 0,
    commissionCents: 0,
    foreignFinalCents: 10000,
    localFinalCents: 10000,
    childClassifications: [],
    appliedRules: [],
    rejectedRules: [],
    restrictions: [],
    ...over,
  };
}

function result(over: Partial<CommercialQuoteResult> = {}): CommercialQuoteResult {
  return {
    available: true,
    candidate: { kind: "no_price" },
    currency: "EUR",
    hotelCurrency: "EUR",
    exchangeRate: 1,
    exchangeRateType: "booking_date",
    exchangeRateDate: "2026-01-01",
    subtotalForeignCents: 0,
    discountForeignCents: 0,
    taxForeignCents: 0,
    commissionForeignCents: 0,
    totalForeignCents: 0,
    totalLocalCents: 0,
    nights: [],
    restrictions: [],
    trace: { agencyId: null, contractId: null, ratePlanId: null, reason: "no_price" },
    ...over,
  };
}

test("nightly amounts roll up into adult/child/board/tax/commission totals", () => {
  const preview = summarizePricingPreview(result({
    totalForeignCents: 24200,
    totalLocalCents: 24200,
    nights: [
      night({ date: "2026-06-01", baseCents: 10000, extraAdultCents: 500, childCents: 800, boardCents: 1200, taxCents: 1100, commissionCents: 900, foreignFinalCents: 12100 }),
      night({ date: "2026-06-02", baseCents: 10000, extraAdultCents: 500, childCents: 800, boardCents: 1200, taxCents: 1100, commissionCents: 900, foreignFinalCents: 12100 }),
    ],
  }));
  assert.equal(preview.adultAmountCents, 21000, "base + extra adult across 2 nights");
  assert.equal(preview.childAmountCents, 1600);
  assert.equal(preview.boardAmountCents, 2400);
  assert.equal(preview.taxCents, 2200);
  assert.equal(preview.commissionCents, 1800);
  assert.equal(preview.subtotalCents, 25000, "adults + children + board");
  assert.equal(preview.totalForeignCents, 24200);
  assert.equal(preview.nights.length, 2);
});

test("per-child charges aggregate into one stable line per ordinal", () => {
  const preview = summarizePricingPreview(result({
    nights: [
      night({ childCents: 500, childClassifications: [
        { age: 4, ordinal: 1, ageBand: "infant", ruleId: "r-free", pricingKind: "free", chargeCents: 0, boardIncluded: true },
        { age: 9, ordinal: 2, ageBand: "child", ruleId: "r-half", pricingKind: "percent_of_base", chargeCents: 500, boardIncluded: false },
      ] }),
      night({ childCents: 500, childClassifications: [
        { age: 4, ordinal: 1, ageBand: "infant", ruleId: "r-free", pricingKind: "free", chargeCents: 0, boardIncluded: true },
        { age: 9, ordinal: 2, ageBand: "child", ruleId: "r-half", pricingKind: "percent_of_base", chargeCents: 500, boardIncluded: false },
      ] }),
    ],
  }));
  assert.equal(preview.childLines.length, 2);
  const [first, second] = preview.childLines;
  assert.deepEqual([first.ordinal, first.pricingKind, first.chargeCents], [1, "free", 0]);
  assert.deepEqual([second.ordinal, second.pricingKind, second.chargeCents], [2, "percent_of_base", 1000], "half-price child summed across 2 nights");
});

test("the selected agency/contract/price-code trace and warnings are surfaced", () => {
  const preview = summarizePricingPreview(result({
    available: false,
    trace: { agencyId: "ag-1", contractId: "ct-1", ratePlanId: "rp-1", reason: "agency_linked_contract" },
    candidate: { kind: "contract", tier: 3, reason: "agency_linked_contract", contract: { contractCode: "SOMMER" } as never },
    restrictions: [{ code: "NO_CONTRACT_RATE", message: "No approved contract rate for 2026-06-02.", date: "2026-06-02" }],
  }));
  assert.equal(preview.available, false);
  assert.deepEqual(preview.candidate, { reason: "agency_linked_contract", agencyId: "ag-1", contractId: "ct-1", ratePlanId: "rp-1", code: "SOMMER" });
  assert.equal(preview.warnings.length, 1);
  assert.equal(preview.warnings[0].code, "NO_CONTRACT_RATE");
  assert.equal(preview.warnings[0].date, "2026-06-02");
});
