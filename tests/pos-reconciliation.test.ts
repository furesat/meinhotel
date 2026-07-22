import test from "node:test";
import assert from "node:assert/strict";
import { reconcilePosDay } from "../lib/pos/reconciliation";

const beer = { quantity: 2, unit_price_gross_cents: 600, tax_rate_percent: 20 }; // 1200 gross
const wine = { quantity: 1, unit_price_gross_cents: 1100, tax_rate_percent: 10 }; // 1100 gross

test("reconcilePosDay sums gross per method via the canonical path", () => {
  const r = reconcilePosDay({
    settledChecks: [
      { settlementMethod: "cash", items: [beer] },
      { settlementMethod: "card", items: [wine] },
      { settlementMethod: "room", items: [beer, wine] },
    ],
    roomFolioChargeCents: 2300,
  });
  assert.equal(r.grossByMethod.cash, 1200);
  assert.equal(r.grossByMethod.card, 1100);
  assert.equal(r.grossByMethod.room, 2300);
  assert.equal(r.grossTotalCents, 4600);
  assert.equal(r.checkCount, 3);
  // net/tax: 1200@20→1000, 1100@10→1000, room(1200@20 + 1100@10)→2000 ⇒ net 4000, tax 600
  assert.equal(r.netCents, 4000);
  assert.equal(r.taxCents, 600);
});

test("room settled total must reconcile with POS folio charges", () => {
  const ok = reconcilePosDay({ settledChecks: [{ settlementMethod: "room", items: [beer] }], roomFolioChargeCents: 1200 });
  assert.equal(ok.reconciled, true);
  assert.deepEqual(ok.discrepancies, []);

  const bad = reconcilePosDay({ settledChecks: [{ settlementMethod: "room", items: [beer] }], roomFolioChargeCents: 1000 });
  assert.equal(bad.reconciled, false);
  assert.equal(bad.discrepancies.length, 1);
  assert.deepEqual(bad.discrepancies[0], { method: "room", settledCents: 1200, recordedCents: 1000, deltaCents: 200 });
});

test("cash/card are only reconciled when a ledger total is supplied (honest null)", () => {
  // No cash ledger row (the current R2 gap) → NOT silently treated as matching,
  // but also not a false discrepancy: it is simply not compared.
  const noLedger = reconcilePosDay({ settledChecks: [{ settlementMethod: "cash", items: [beer] }], roomFolioChargeCents: 0 });
  assert.equal(noLedger.reconciled, true);
  assert.equal(noLedger.discrepancies.length, 0);

  // With a ledger total that disagrees → a surfaced discrepancy.
  const mism = reconcilePosDay({ settledChecks: [{ settlementMethod: "cash", items: [beer] }], roomFolioChargeCents: 0, cashPaymentCents: 1000 });
  assert.equal(mism.reconciled, false);
  assert.equal(mism.discrepancies[0]?.method, "cash");
  assert.equal(mism.discrepancies[0]?.deltaCents, 200);
});

test("an empty day reconciles to zero", () => {
  const r = reconcilePosDay({ settledChecks: [], roomFolioChargeCents: 0 });
  assert.deepEqual(r.grossByMethod, { room: 0, cash: 0, card: 0 });
  assert.equal(r.grossTotalCents, 0);
  assert.equal(r.reconciled, true);
});
