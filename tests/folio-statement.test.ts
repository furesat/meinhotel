// buildFolio produces the guest's account statement — the on-screen folio tab
// and the printed folio/proforma PDF. It had no unit tests; these cover the two
// defects found in it:
//   1. the printed statement was built from invoices and payments only, so every
//      folio charge (minibar, restaurant, POS, manual extras) was missing;
//   2. a stay posted to the folio AND invoiced appeared as two charges, because
//      nothing links folio_entries to the invoice that rebuilt them.

import test from "node:test";
import assert from "node:assert/strict";
import { buildFolio, type FolioEntry, type FolioInvoice, type FolioPayment } from "@/lib/payments/folio";

const CURRENCY = "EUR";

function invoice(over: Partial<FolioInvoice> = {}): FolioInvoice {
  return {
    id: "inv-1",
    invoice_number: "2026-000001",
    type: "invoice",
    status: "issued",
    total_gross_cents: 30000,
    currency: CURRENCY,
    issued_at: "2026-09-04T10:00:00Z",
    created_at: "2026-09-01T10:00:00Z",
    ...over,
  } as FolioInvoice;
}

function entry(over: Partial<FolioEntry> = {}): FolioEntry {
  return {
    id: "fe-1",
    entry_type: "charge",
    description: "Minibar",
    amount_cents: 1800,
    posting_date: "2026-09-03",
    invoice_id: null,
    payment_id: null,
    ...over,
  } as FolioEntry;
}

function payment(over: Partial<FolioPayment> = {}): FolioPayment {
  return {
    id: "pay-1",
    type: "charge",
    method: "card",
    amount_cents: 10000,
    currency: CURRENCY,
    paid_at: "2026-09-05T09:00:00Z",
    reference: null,
    notes: null,
    invoice_id: null,
    reservation_id: "res-1",
    fiscal_status: "not_required",
    ...over,
  } as FolioPayment;
}

test("REGRESSION: folio charges appear on the statement", () => {
  // The printed folio route passed no entries at all, so this consumption was
  // invisible on the document the guest is handed at check-out.
  const folio = buildFolio({
    invoices: [],
    payments: [],
    folioEntries: [entry({ amount_cents: 1800 }), entry({ id: "fe-2", description: "Restaurant", amount_cents: 4200 })],
    currency: CURRENCY,
  });
  assert.equal(folio.openBalanceCents, 6000);
  assert.equal(folio.totalChargesCents, 6000);
  assert.equal(folio.rows.length, 2);
  assert.deepEqual(folio.rows.map((r) => r.type), ["folio_charge", "folio_charge"]);
});

test("REGRESSION: a posted-then-invoiced stay is one charge, not two", () => {
  // post_full_reservation_stay wrote three nights onto the folio; the invoice
  // rebuilt the same nights from the pricing model and was issued.
  const nights = [1, 2, 3].map((n) =>
    entry({ id: `fe-n${n}`, description: `Accommodation 2026-09-0${n}`, amount_cents: 10000, posting_date: `2026-09-0${n}`, source: "accommodation" }),
  );
  const folio = buildFolio({ invoices: [invoice()], payments: [], folioEntries: nights, currency: CURRENCY });
  assert.equal(folio.openBalanceCents, 30000, "300 EUR, not 600 EUR");
  assert.equal(folio.rows.filter((r) => r.type === "folio_charge").length, 0, "the twin rows are suppressed");
  assert.equal(folio.status, "unpaid");
});

test("the room charge stays visible while no invoice is issued", () => {
  const nights = [entry({ description: "Accommodation 2026-09-01", amount_cents: 10000, source: "accommodation" })];
  const folio = buildFolio({ invoices: [], payments: [], folioEntries: nights, currency: CURRENCY });
  assert.equal(folio.openBalanceCents, 10000);
  assert.equal(folio.rows.length, 1);
});

test("a draft invoice does not suppress the posted room charge", () => {
  // A draft is not a receivable, so the folio row is still the only real charge
  // — suppressing it here would zero the statement.
  const folio = buildFolio({
    invoices: [invoice({ status: "draft", invoice_number: null, issued_at: null })],
    payments: [],
    folioEntries: [entry({ amount_cents: 10000, source: "accommodation" })],
    currency: CURRENCY,
  });
  assert.ok(folio.rows.some((r) => r.type === "folio_charge"), "the guest's real charge is still shown");
});

test("an issued invoice hides only the room charge, never the extras", () => {
  const folio = buildFolio({
    invoices: [invoice()],
    payments: [],
    folioEntries: [
      entry({ id: "fe-room", amount_cents: 30000, source: "accommodation" }),
      entry({ id: "fe-bar", description: "Minibar", amount_cents: 1800, source: "pos" }),
      entry({ id: "fe-extra", description: "Late checkout", amount_cents: 2000, source: "front_desk" }),
    ],
    currency: CURRENCY,
  });
  assert.equal(folio.openBalanceCents, 33800, "invoice 300 + minibar 18 + extra 20");
  assert.equal(folio.rows.filter((r) => r.type === "folio_charge").length, 2);
});

test("a cancelled invoice and its credit note net out and the twin returns", () => {
  // cancel_invoice() always issues a credit note and leaves the original
  // cancelled, so the accommodation is no longer billed and its folio row is the
  // only remaining charge.
  const folio = buildFolio({
    invoices: [
      invoice({ status: "cancelled" }),
      invoice({ id: "inv-2", type: "credit_note", status: "issued", total_gross_cents: 30000, invoice_number: "2026-000002" }),
    ],
    payments: [],
    folioEntries: [entry({ amount_cents: 30000, source: "accommodation" })],
    currency: CURRENCY,
  });
  assert.equal(folio.openBalanceCents, 30000, "the folio row carries the charge again");
});

test("payments and refunds move the balance in the right direction", () => {
  const folio = buildFolio({
    invoices: [invoice()],
    payments: [payment({ amount_cents: 10000 }), payment({ id: "pay-2", type: "refund", amount_cents: 2500 })],
    folioEntries: [],
    currency: CURRENCY,
  });
  assert.equal(folio.totalPaymentsCents, 10000);
  assert.equal(folio.totalRefundsCents, 2500);
  assert.equal(folio.openBalanceCents, 22500, "300 − 100 + 25");
  assert.equal(folio.status, "partially_paid");
});

test("the running balance column follows posting order", () => {
  const folio = buildFolio({
    invoices: [],
    payments: [payment({ amount_cents: 5000, paid_at: "2026-09-04T09:00:00Z" })],
    folioEntries: [
      entry({ id: "fe-a", amount_cents: 3000, posting_date: "2026-09-01" }),
      entry({ id: "fe-b", amount_cents: 4000, posting_date: "2026-09-02" }),
    ],
    currency: CURRENCY,
  });
  assert.deepEqual(folio.rows.map((r) => r.balance_cents), [3000, 7000, 2000]);
});
