import test from "node:test";
import assert from "node:assert/strict";
import { buildCommercialPricingSave, RESERVATION_PRICING_RESOLVER_VERSION } from "../lib/reservation-pricing/commercial-save";
import type { CommercialQuoteResult, NightTrace } from "../lib/commercial-pricing/types";

// The trusted-save payload builder: nights in HOTEL currency, every night valid
// against final = original + tax - discount, the total is the sum of the nights,
// and the frozen snapshot carries the resolver version + occupant ages + trace.

function night(over: Partial<NightTrace> = {}): NightTrace {
  return {
    date: "2026-06-01", periodId: "p", occupancyScenario: "double",
    baseCents: 10000, extraAdultCents: 0, extraBedCents: 0, childCents: 0, boardCents: 0,
    discountCents: 0, taxCents: 1000, commissionCents: 500,
    foreignFinalCents: 11000, localFinalCents: 11000,
    childClassifications: [], appliedRules: [], rejectedRules: [], restrictions: [],
    ...over,
  };
}

function quote(over: Partial<CommercialQuoteResult> = {}): CommercialQuoteResult {
  return {
    available: true, candidate: { kind: "no_price" },
    currency: "EUR", hotelCurrency: "EUR", exchangeRate: 1, exchangeRateType: "booking_date", exchangeRateDate: "2026-01-01",
    subtotalForeignCents: 0, discountForeignCents: 0, taxForeignCents: 0, commissionForeignCents: 0,
    totalForeignCents: 0, totalLocalCents: 0, nights: [], restrictions: [],
    trace: { agencyId: "ag-1", contractId: "ct-1", ratePlanId: "rp-1", reason: "agency_linked_contract" },
    ...over,
  };
}

test("same-currency quote maps 1:1 and totals the nights", () => {
  const payload = buildCommercialPricingSave(
    quote({ currency: "EUR", exchangeRate: 1, nights: [night(), night({ date: "2026-06-02" })] }),
    { hotelCurrency: "EUR", adults: 2, childAgeBySlot: [{ slotKey: "child-0", age: 5 }] },
  );
  assert.equal(payload.currency, "EUR");
  assert.equal(payload.foreignCurrency, "EUR");
  assert.equal(payload.nights.length, 2);
  for (const n of payload.nights) {
    assert.equal(n.final_cents, n.original_base_cents + n.tax_cents - n.discount_cents, "night math holds");
    assert.equal(n.original_base_cents, 10000);
    assert.equal(n.final_cents, 11000);
    assert.equal(n.commission_cents, 500);
  }
  assert.equal(payload.totalLocalCents, 22000);
  assert.equal(payload.commissionLocalCents, 1000);
  assert.equal(payload.agencyId, "ag-1");
  assert.equal(payload.contractId, "ct-1");
  assert.equal(payload.snapshot.resolverVersion, RESERVATION_PRICING_RESOLVER_VERSION);
  assert.deepEqual(payload.snapshot.childAgeBySlot, [{ slotKey: "child-0", age: 5 }]);
});

test("a foreign-currency quote converts every night into hotel currency and stays night-valid", () => {
  const payload = buildCommercialPricingSave(
    quote({ currency: "USD", exchangeRate: 2, nights: [night({ baseCents: 5000, taxCents: 500, discountCents: 0, commissionCents: 250 })] }),
    { hotelCurrency: "EUR" },
  );
  assert.equal(payload.currency, "EUR");
  assert.equal(payload.foreignCurrency, "USD");
  const n = payload.nights[0];
  assert.equal(n.original_base_cents, 10000, "5000 foreign × 2");
  assert.equal(n.tax_cents, 1000);
  assert.equal(n.final_cents, 11000, "original + tax - discount");
  assert.equal(n.commission_cents, 500);
  assert.equal(payload.totalLocalCents, 11000);
});
