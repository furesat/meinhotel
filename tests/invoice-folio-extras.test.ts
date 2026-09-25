import test from "node:test";
import assert from "node:assert/strict";
import { folioExtraItems, isFolioExtraUnsupportedError, takenFolioEntryIds } from "../lib/invoices/folio-extras";

const entry = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  entry_type: "charge",
  description: "Minibar",
  quantity: 1,
  unit_price_gross_cents: 450,
  amount_cents: 450,
  tax_rate_percent: 20,
  payment_id: null,
  source: "front_desk",
  posting_date: "2026-09-20",
  ...over,
});

test("every unbilled extra becomes one invoice line bound to its folio entry", () => {
  const items = folioExtraItems(
    [
      entry("room", { source: "accommodation", amount_cents: 12000, unit_price_gross_cents: 12000 }),
      entry("beer", { description: "Bier", quantity: 2, unit_price_gross_cents: 450, amount_cents: 900, posting_date: "2026-09-21" }),
      entry("bar", { source: "pos", description: "Bar 12", quantity: 1.5, unit_price_gross_cents: 300, amount_cents: 500, tax_rate_percent: "10" }),
      entry("pay", { entry_type: "payment", amount_cents: -900, payment_id: "p1" }),
      entry("tr1", { entry_type: "transfer", amount_cents: -900 }),
      entry("disc", { entry_type: "discount", description: "Kulanz", quantity: 1, unit_price_gross_cents: 0, amount_cents: -200, posting_date: "2026-09-22" }),
      entry("old", {}),
    ],
    new Set(["old"]),
    5,
  );
  assert.deepEqual(items.map((i) => i.folio_entry_id), ["bar", "beer", "disc"]);
  assert.deepEqual(items[0], {
    description: "Bar 12", kind: "extra", quantity: 1, unit_price_gross_cents: 500, tax_rate_percent: 10,
    line_gross_cents: 500, sort_order: 5, folio_entry_id: "bar",
  });
  assert.equal(items[1].quantity, 2);
  assert.equal(items[1].unit_price_gross_cents, 450);
  assert.equal(items[1].line_gross_cents, 900);
  assert.equal(items[2].line_gross_cents, -200);
  assert.equal(items[2].unit_price_gross_cents, -200);
  for (const item of items) assert.equal(Math.round(item.quantity * item.unit_price_gross_cents), item.line_gross_cents);
});

test("entries on a draft or issued invoice are taken; a cancelled invoice releases them", () => {
  const taken = takenFolioEntryIds(
    [
      { id: "i1", type: "invoice", status: "issued" },
      { id: "i2", type: "invoice", status: "draft" },
      { id: "i3", type: "invoice", status: "cancelled" },
      { id: "c1", type: "credit_note", status: "issued" },
    ],
    [
      { invoice_id: "i1", folio_entry_id: "a" },
      { invoice_id: "i2", folio_entry_id: "b" },
      { invoice_id: "i3", folio_entry_id: "c" },
      { invoice_id: "c1", folio_entry_id: "d" },
      { invoice_id: "i1", folio_entry_id: null },
    ],
  );
  assert.deepEqual([...taken].sort(), ["a", "b"]);
  assert.deepEqual([...takenFolioEntryIds([{ id: "i1", type: "invoice", status: "issued" }, { id: "i2", type: "invoice", status: "draft" }], [{ invoice_id: "i1", folio_entry_id: "a" }, { invoice_id: "i2", folio_entry_id: "b" }], ["issued"])], ["a"]);
});

test("detects an RPC that does not know folio lines yet", () => {
  assert.equal(isFolioExtraUnsupportedError({ message: "invoice_payload_invalid: item_4 unknown_field" }), true);
  assert.equal(isFolioExtraUnsupportedError({ message: "invoice_draft_forbidden" }), false);
  assert.equal(isFolioExtraUnsupportedError(null), false);
});

test("the folio view does not count an extra twice once an issued invoice bills it", async () => {
  const { buildFolio } = await import("../lib/payments/folio");
  const base = {
    invoices: [{ id: "i1", invoice_number: "1", type: "invoice" as const, status: "issued" as const, total_gross_cents: 900, currency: "EUR", issued_at: "2026-09-22T10:00:00Z", created_at: "2026-09-22T10:00:00Z" }],
    payments: [],
    folioEntries: [
      { id: "beer", entry_type: "charge" as const, description: "Bier", amount_cents: 900, posting_date: "2026-09-21", source: "pos" },
      { id: "late", entry_type: "charge" as const, description: "Minibar", amount_cents: 300, posting_date: "2026-09-22", source: "front_desk" },
    ],
    currency: "EUR",
  };
  assert.equal(buildFolio(base).openBalanceCents, 900 + 900 + 300, "without links the extra is counted on both sides");
  assert.equal(buildFolio({ ...base, invoicedFolioEntryIds: new Set(["beer"]) }).openBalanceCents, 900 + 300);
});
