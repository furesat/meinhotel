import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { classifyInvoiceError, invoiceOutcomeMessage, type InvoiceOutcomeKind } from "../lib/invoices/transactions";
import { sellerForInvoice, invoiceIsFrozen, staySnapshotForInvoice } from "../lib/invoices/snapshot";
import { computeInvoiceTotals } from "../lib/invoices/money";

const migration = readFileSync("supabase/migrations/202607170007_invoice_folio_transaction_layer.sql", "utf8");
const invoiceAction = readFileSync("server/actions/invoices.ts", "utf8");
const reservationAction = readFileSync("server/actions/reservations.ts", "utf8");
const pdfRoute = readFileSync("app/(app)/invoices/[id]/pdf/route.ts", "utf8");

// ── Token-first error classification ─────────────────────────────────────────
describe("invoice error classification", () => {
  it("PT409 + invalid_invoice_state and PT409 + invoice_already_issued map differently", () => {
    assert.equal(classifyInvoiceError({ code: "PT409", message: "invalid_invoice_state" }).kind, "invalid_invoice_state");
    assert.equal(classifyInvoiceError({ code: "PT409", message: "invoice_already_issued" }).kind, "invoice_already_issued");
  });
  it("keys on the token before the SQLSTATE", () => {
    assert.equal(classifyInvoiceError({ code: "PT404", message: "invoice_not_found" }).kind, "not_found");
    assert.equal(classifyInvoiceError({ code: "PT401", message: "invoice_forbidden" }).kind, "forbidden");
    assert.equal(classifyInvoiceError({ code: "PT431", message: "invoice_idempotency_conflict" }).kind, "idempotency_conflict");
    assert.equal(classifyInvoiceError({ code: "PT422", message: "invoice_snapshot_incomplete" }).kind, "snapshot_incomplete");
    assert.equal(classifyInvoiceError({ code: "PT443", message: "checkout_balance_due" }).kind, "checkout_balance_due");
  });
  it("falls back to SQLSTATE when the token is absent", () => {
    assert.equal(classifyInvoiceError({ code: "PT404" }).kind, "not_found");
    assert.equal(classifyInvoiceError({ code: "PT443", message: "some driver text" }).kind, "checkout_balance_due");
  });
  it("detects migration-unavailable", () => {
    assert.equal(classifyInvoiceError({ code: "42883", message: "function issue_invoice does not exist" }).kind, "migration_unavailable");
    assert.equal(classifyInvoiceError({ code: "PGRST202", message: "Could not find the function" }).kind, "migration_unavailable");
  });
  it("does not parse arbitrary human sentences", () => {
    assert.equal(classifyInvoiceError({ code: "XX000", message: "the invoice_already_issued flag was odd" }).kind, "error");
  });
  it("carries the checkout balance detail through", () => {
    assert.equal(classifyInvoiceError({ code: "PT443", message: "checkout_balance_due", detail: "8200" }).detail, "8200");
  });
  it("every declared InvoiceOutcomeKind is reachable", () => {
    const reachable = new Set<InvoiceOutcomeKind>();
    for (const e of [
      { code: "PT404", message: "invoice_not_found" },
      { code: "PT401", message: "invoice_forbidden" },
      { code: "PT409", message: "invalid_invoice_state" },
      { code: "PT409", message: "invoice_already_issued" },
      { code: "PT431", message: "invoice_idempotency_conflict" },
      { code: "PT422", message: "invoice_snapshot_incomplete" },
      { code: "PT443", message: "checkout_balance_due" },
      { code: "42883", message: "function issue_invoice does not exist" },
      { code: "XX000", message: "boom" },
    ]) {
      reachable.add(classifyInvoiceError(e).kind);
    }
    for (const kind of [
      "not_found", "forbidden", "invalid_invoice_state", "invoice_already_issued",
      "idempotency_conflict", "snapshot_incomplete", "checkout_balance_due", "migration_unavailable", "error",
    ] as InvoiceOutcomeKind[]) {
      assert.ok(reachable.has(kind), `kind ${kind} must be reachable`);
    }
  });
  it("has a message for every non-ok kind", () => {
    for (const kind of [
      "not_found", "forbidden", "invalid_invoice_state", "invoice_already_issued",
      "idempotency_conflict", "snapshot_incomplete", "checkout_balance_due", "migration_unavailable", "error",
    ] as InvoiceOutcomeKind[]) {
      assert.ok(invoiceOutcomeMessage({ kind }).length > 0);
    }
  });
});

// ── Snapshot rendering (issued reads frozen data, draft reads live) ──────────
describe("invoice snapshot rendering", () => {
  const live = { name: "Live Name", legal_name: "Live GmbH", legal_address: "Live St 1", address_street: null, address_zip: "1000", address_city: "Wien", country: "AT", tax_id: "ATU-LIVE", iban: "AT-LIVE", bic: null, invoice_footer: null, contact_email: null, contact_phone: null };
  const issued = { status: "issued", seller_name: "Frozen Name", seller_legal_name: "Frozen GmbH", seller_address: "Frozen St 9", seller_postal_code: "1010", seller_city: "Graz", seller_country: "AT", seller_vat_id: "ATU-FROZEN", seller_iban: "AT-FROZEN", seller_bic: "BICX", seller_email: null, seller_phone: null, seller_footer: "danke" };

  it("issued invoices render the frozen seller snapshot, not live hotel data", () => {
    const s = sellerForInvoice(issued as { status: string }, live);
    assert.equal(s.legal_name, "Frozen GmbH");
    assert.equal(s.tax_id, "ATU-FROZEN");
    assert.equal(s.legal_address, "Frozen St 9");
    assert.equal(s.address_city, "Graz");
  });
  it("draft invoices preview live hotel data", () => {
    const s = sellerForInvoice({ status: "draft" }, live);
    assert.equal(s.legal_name, "Live GmbH");
    assert.equal(s.tax_id, "ATU-LIVE");
  });
  it("a later hotel rename cannot change an issued document (frozen fields win)", () => {
    const renamed = { ...live, legal_name: "RENAMED", tax_id: "CHANGED" };
    const s = sellerForInvoice(issued as { status: string }, renamed);
    assert.equal(s.legal_name, "Frozen GmbH");
    assert.equal(s.tax_id, "ATU-FROZEN");
  });
  it("invoiceIsFrozen is true only for issued/cancelled", () => {
    assert.equal(invoiceIsFrozen("draft"), false);
    assert.equal(invoiceIsFrozen("issued"), true);
    assert.equal(invoiceIsFrozen("cancelled"), true);
  });
  it("stay snapshot is null for drafts and populated for issued", () => {
    assert.equal(staySnapshotForInvoice({ status: "draft" }), null);
    const stay = staySnapshotForInvoice({ status: "issued", stay_room_number: "101" } as { status: string });
    assert.equal(stay?.roomNumber, "101");
  });
});

// ── Deterministic money / multi-rate tax / credit-note reversal ──────────────
describe("invoice money determinism", () => {
  it("groups multiple tax rates and derives net/tax per group", () => {
    const t = computeInvoiceTotals([
      { quantity: 2, unit_price_gross_cents: 11000, tax_rate_percent: 10 },
      { quantity: 1, unit_price_gross_cents: 1200, tax_rate_percent: 20 },
    ]);
    assert.equal(t.total_gross_cents, 23200);
    assert.equal(t.subtotal_net_cents, 21000); // 20000 + 1000
    assert.equal(t.tax_total_cents, 2200);
    assert.equal(t.groups.length, 2);
  });
  it("credit-note reversal is the exact negative of the original totals", () => {
    const lines = [
      { quantity: 2, unit_price_gross_cents: 11000, tax_rate_percent: 10 },
      { quantity: 1, unit_price_gross_cents: 1200, tax_rate_percent: 20 },
    ];
    const orig = computeInvoiceTotals(lines);
    const credit = computeInvoiceTotals(lines.map((l) => ({ ...l, unit_price_gross_cents: -l.unit_price_gross_cents })));
    assert.equal(credit.total_gross_cents, -orig.total_gross_cents);
    assert.equal(credit.subtotal_net_cents, -orig.subtotal_net_cents);
    assert.equal(credit.tax_total_cents, -orig.tax_total_cents);
  });
});

// ── Static guarantees on the migration + server actions ──────────────────────
describe("invoice/folio migration + action guarantees", () => {
  it("migration is transaction-wrapped with a preflight abort", () => {
    assert.match(migration, /^\s*begin\s*;/im);
    assert.match(migration, /commit\s*;\s*$/i);
    assert.match(migration, /invoice_folio_integrity_repair_required[\s\S]*PT450/i);
  });
  it("issuance freezes seller + stay snapshots and recomputes server totals", () => {
    assert.match(migration, /create or replace function public\.issue_invoice\(p_invoice_id uuid, p_idempotency_key text/i);
    assert.match(migration, /seller_legal_name\s*=\s*v_hotel\.legal_name/i);
    assert.match(migration, /stay_room_number\s*=\s*v_res\.room_number/i);
    assert.match(migration, /invoice_amount_snapshot\(p_invoice_id\)/i);
    // number comes from the DB sequence allocator, never application max()+1
    assert.match(migration, /next_invoice_number\(v\.hotel_id, v_year\)/i);
  });
  it("issuance is idempotent and rejects a conflicting key with PT431", () => {
    assert.match(migration, /invoice_idempotency_conflict[\s\S]*PT431/i);
    assert.match(migration, /invoices_hotel_issue_key_unique/i);
  });
  it("credit note is a real reversal document with a same-hotel FK and one-per-original guard", () => {
    assert.match(migration, /create or replace function public\.create_credit_note/i);
    assert.match(migration, /invoices_hotel_cancels_fkey[\s\S]*references public\.invoices\(hotel_id, id\)/i);
    assert.match(migration, /invoices_one_credit_note_per_original/i);
    assert.match(migration, /-unit_price_gross_cents/); // reversed items, not a negative payment
  });
  it("checkout gate + authoritative balance functions exist", () => {
    assert.match(migration, /create or replace function public\.checkout_reservation/i);
    assert.match(migration, /checkout_balance_due[\s\S]*PT443/i);
    assert.match(migration, /create or replace function public\.calculate_invoice_balance/i);
    assert.match(migration, /create or replace function public\.calculate_reservation_balance/i);
    // delegates to the unchanged reservation transition rather than reimplementing it
    assert.match(migration, /public\.transition_pms_reservation\(p_hotel_id, p_reservation_id, 'checked_out'/i);
  });
  it("explicitly revokes EXECUTE from PUBLIC and anon, then grants minimum roles", () => {
    assert.match(migration, /revoke all on function public\.next_invoice_number\(uuid, integer\) from public, anon, authenticated/i);
    assert.match(migration, /revoke all on function public\.issue_invoice\(uuid, text\) from public, anon/i);
    assert.match(migration, /revoke all on function public\.create_credit_note\(uuid, text\) from public, anon/i);
    assert.match(migration, /revoke all on function public\.checkout_reservation\(uuid, uuid, boolean\) from public, anon/i);
    assert.match(migration, /grant execute on function public\.issue_invoice\(uuid, text\) to authenticated/i);
  });
  it("adds covering indexes for the composite financial FKs", () => {
    for (const idx of [
      "payments_hotel_invoice_idx", "payments_hotel_reservation_idx", "invoice_items_hotel_invoice_idx",
      "invoices_hotel_reservation_idx", "folio_entries_hotel_invoice_idx", "folio_entries_hotel_payment_idx",
    ]) {
      assert.match(migration, new RegExp(`create index if not exists ${idx}`, "i"));
    }
  });
  it("server action issues/credits ONLY through the transaction wrappers (no direct rpc, no app numbering)", () => {
    assert.match(invoiceAction, /issueInvoiceTransaction\(/);
    assert.match(invoiceAction, /createCreditNoteTransaction\(/);
    assert.doesNotMatch(invoiceAction, /\.rpc\(["']issue_invoice["']/);
    assert.doesNotMatch(invoiceAction, /\.rpc\(["']cancel_invoice["']/);
    assert.doesNotMatch(invoiceAction, /max\(\s*invoice_number/i);
    // stable pre-submit idempotency key is read from the form
    assert.match(invoiceAction, /formString\(formData, "idempotency_key"\)/);
  });
  it("checkout runs through the balance-gated wrapper", () => {
    assert.match(reservationAction, /checkoutReservationTransaction\(/);
  });
  it("the issued PDF renders from the frozen seller snapshot", () => {
    assert.match(pdfRoute, /sellerForInvoice\(/);
  });
});
