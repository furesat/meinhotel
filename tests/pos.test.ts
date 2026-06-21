import test from "node:test";
import assert from "node:assert/strict";
import { canEditPosCheck, canSettlePosCheck, posCheckTotals, posLineGross } from "../lib/pos/totals";

test("posLineGross prefers a stored line total, else unit × quantity", () => {
  assert.equal(posLineGross({ quantity: 3, unit_price_gross_cents: 500 }), 1500);
  assert.equal(posLineGross({ quantity: 3, unit_price_gross_cents: 500, line_gross_cents: 1400 }), 1400);
});

test("posCheckTotals sums gross and derives net/tax per line", () => {
  const totals = posCheckTotals([
    { quantity: 2, unit_price_gross_cents: 600, tax_rate_percent: 20 }, // 1200 gross
    { quantity: 1, unit_price_gross_cents: 1100, tax_rate_percent: 10 }, // 1100 gross
  ]);
  assert.equal(totals.grossCents, 2300);
  assert.equal(totals.itemCount, 2);
  // net: 1200/1.2=1000, 1100/1.1=1000 → 2000; tax 300
  assert.equal(totals.netCents, 2000);
  assert.equal(totals.taxCents, 300);
});

test("posCheckTotals treats zero-rate lines as fully net", () => {
  const totals = posCheckTotals([{ quantity: 1, unit_price_gross_cents: 500, tax_rate_percent: 0 }]);
  assert.equal(totals.netCents, 500);
  assert.equal(totals.taxCents, 0);
});

test("an empty check has zero totals", () => {
  const totals = posCheckTotals([]);
  assert.deepEqual(totals, { grossCents: 0, netCents: 0, taxCents: 0, itemCount: 0 });
});

test("only open checks can be edited; settling needs an open check with items", () => {
  assert.equal(canEditPosCheck("open"), true);
  assert.equal(canEditPosCheck("settled"), false);
  assert.equal(canEditPosCheck("void"), false);
  assert.equal(canSettlePosCheck("open", 0), false);
  assert.equal(canSettlePosCheck("open", 2), true);
  assert.equal(canSettlePosCheck("settled", 2), false);
});
