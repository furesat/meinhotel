// The desk headline figure. The bug this guards: an in-house guest with
// unbilled consumption and no issued invoice read "0,00 €" at the front desk.

import test from "node:test";
import assert from "node:assert/strict";
import { deskBalanceView } from "@/lib/front-office/desk-balance";

test("REGRESSION: unbilled consumption is no longer invisible", () => {
  // Nothing invoiced yet, € 500 of minibar/restaurant posted to the folio.
  const view = deskBalanceView(0, [
    { amount_cents: 30000, invoice_id: null, payment_id: null },
    { amount_cents: 20000, invoice_id: null, payment_id: null },
  ]);
  assert.equal(view.invoicedOpenCents, 0, "legal receivable really is zero");
  assert.equal(view.unbilledCents, 50000);
  assert.equal(view.currentDueCents, 50000, "the desk headlines what the guest owes now");
  assert.equal(view.differs, true);
});

test("entries already on an invoice are not counted twice", () => {
  // The invoiced balance already contains this charge; counting the folio row
  // again is exactly the double count buildFolio can produce.
  const view = deskBalanceView(12000, [
    { amount_cents: 12000, invoice_id: "inv-1", payment_id: null },
  ]);
  assert.equal(view.unbilledCents, 0);
  assert.equal(view.currentDueCents, 12000);
  assert.equal(view.differs, false);
});

test("payment rows on the folio are not charges", () => {
  const view = deskBalanceView(5000, [
    { amount_cents: -5000, invoice_id: null, payment_id: "pay-1" },
    { amount_cents: 2500, invoice_id: null, payment_id: null },
  ]);
  assert.equal(view.unbilledCents, 2500, "only the real unbilled charge counts");
  assert.equal(view.currentDueCents, 7500);
});

test("a fully settled account agrees on both figures", () => {
  const view = deskBalanceView(0, [{ amount_cents: 9000, invoice_id: "inv-1", payment_id: null }]);
  assert.equal(view.currentDueCents, 0);
  assert.equal(view.invoicedOpenCents, 0);
  assert.equal(view.differs, false);
  assert.equal(view.truncated, false);
});

test("credits and refunds keep their sign", () => {
  const view = deskBalanceView(-2000, [{ amount_cents: -500, invoice_id: null, payment_id: null }]);
  assert.equal(view.currentDueCents, -2500, "guest is in credit");
  assert.equal(view.differs, true);
});

test("a capped entry page is reported as incomplete, never as a total", () => {
  const entries = Array.from({ length: 101 }, () => ({
    amount_cents: 100,
    invoice_id: null,
    payment_id: null,
  }));
  const view = deskBalanceView(0, entries, 101);
  assert.equal(view.truncated, true, "caller must show this as a lower bound");
  assert.equal(view.unbilledCents, 10100);
});

test("an unfilled page is not truncated", () => {
  const view = deskBalanceView(0, [{ amount_cents: 100, invoice_id: null, payment_id: null }], 101);
  assert.equal(view.truncated, false);
});

test("no entries at all falls back to the invoiced balance", () => {
  const view = deskBalanceView(7500, []);
  assert.equal(view.currentDueCents, 7500);
  assert.equal(view.unbilledCents, 0);
  assert.equal(view.differs, false);
});
