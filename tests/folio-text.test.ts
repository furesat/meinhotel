import test from "node:test";
import assert from "node:assert/strict";
import { folioEntryNote, folioEntryText } from "../lib/payments/folio-text";
import { buildFolio } from "../lib/payments/folio";

test("a posted night reads as a night in the reader's language", () => {
  assert.equal(folioEntryText("Accommodation 2026-12-24", "de"), "Übernachtung · 24.12.2026");
  assert.equal(folioEntryText("Accommodation 2026-12-24", "tr"), "Konaklama · 24.12.2026");
  assert.equal(folioEntryText("Accommodation voucher", "de"), "Accommodation voucher");
});

test("reference data never reaches the guest's folio, notes do", () => {
  assert.equal(folioEntryNote('{"source": "rate_plan", "currency": "EUR"}'), null);
  assert.equal(folioEntryNote("{Zimmer 12} geteilt"), "{Zimmer 12} geteilt");
  assert.equal(folioEntryNote("  Kulanz "), "Kulanz");
  const folio = buildFolio({
    invoices: [],
    payments: [{ id: "p", type: "charge", method: "card", amount_cents: 100, currency: "EUR", paid_at: "2026-12-24T23:30:00Z", reference: null, notes: null, invoice_id: null, reservation_id: "r", fiscal_status: "not_fiscalized" }],
    folioEntries: [{ id: "n", entry_type: "charge", description: "Accommodation 2026-12-24", amount_cents: 100, posting_date: "2026-12-24", source: "accommodation", target_window: "main", notes: '{"reservation_night_price_id":"x"}' }],
    currency: "EUR",
    timezone: "Europe/Vienna",
    language: "de",
  });
  assert.deepEqual(folio.rows.map((row) => [row.date, row.description]), [["2026-12-24", "Übernachtung · 24.12.2026"], ["2026-12-25", "Karte"]]);
});
