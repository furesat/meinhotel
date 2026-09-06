// The desk headline figure. Two bugs are guarded here:
//   1. an in-house guest with unbilled consumption and no issued invoice read
//      "0,00 €" at the front desk;
//   2. a stay posted to the folio AND then invoiced read double, because the
//      room charge exists in both places and nothing links them.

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

test("REGRESSION: a posted-then-invoiced stay is not charged twice", () => {
  // 3 × 100 € posted by post_full_reservation_stay, then invoiced from the
  // pricing model. The folio rows carry no invoice_id — nothing sets one — so
  // only `source` tells the desk they are the same money.
  const nights = [1, 2, 3].map(() => ({
    amount_cents: 10000,
    invoice_id: null,
    payment_id: null,
    source: "accommodation",
  }));
  const view = deskBalanceView(30000, nights, { accommodationInvoiced: true });
  assert.equal(view.currentDueCents, 30000, "300 €, not 600 €");
  assert.equal(view.unbilledCents, 0);
  assert.equal(view.accommodationOnInvoiceCents, 30000, "the suppression stays auditable");
  assert.equal(view.differs, false);
});

test("posted accommodation still counts while no invoice is issued", () => {
  // In-house guest, stay posted to the folio, invoice not created yet.
  const view = deskBalanceView(0, [
    { amount_cents: 10000, invoice_id: null, payment_id: null, source: "accommodation" },
  ]);
  assert.equal(view.currentDueCents, 10000);
  assert.equal(view.accommodationOnInvoiceCents, 0);
});

test("an issued invoice hides only the room charge, never the minibar", () => {
  const view = deskBalanceView(30000, [
    { amount_cents: 30000, invoice_id: null, payment_id: null, source: "accommodation" },
    { amount_cents: 1800, invoice_id: null, payment_id: null, source: "pos" },
    { amount_cents: 700, invoice_id: null, payment_id: null, source: "front_desk" },
  ], { accommodationInvoiced: true });
  assert.equal(view.unbilledCents, 2500, "POS and desk charges are never on a reservation invoice");
  assert.equal(view.currentDueCents, 32500);
  assert.equal(view.differs, true);
});

test("cancelling the invoice brings the posted stay back into view", () => {
  // A credit note cancels the original, so calculate_reservation_balance drops
  // it — the folio twin has to reappear or the guest owes nothing on screen.
  const entries = [
    { amount_cents: 30000, invoice_id: null, payment_id: null, source: "accommodation" },
  ];
  assert.equal(deskBalanceView(0, entries, { accommodationInvoiced: false }).currentDueCents, 30000);
});

test("entries already on an invoice are not counted twice", () => {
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
  const view = deskBalanceView(0, entries, { entryLimit: 101 });
  assert.equal(view.truncated, true, "caller must show this as a lower bound");
  assert.equal(view.unbilledCents, 10100);
});

test("an unfilled page is not truncated", () => {
  const view = deskBalanceView(
    0,
    [{ amount_cents: 100, invoice_id: null, payment_id: null }],
    { entryLimit: 101 },
  );
  assert.equal(view.truncated, false);
});

test("no entries at all falls back to the invoiced balance", () => {
  const view = deskBalanceView(7500, []);
  assert.equal(view.currentDueCents, 7500);
  assert.equal(view.unbilledCents, 0);
  assert.equal(view.differs, false);
});
