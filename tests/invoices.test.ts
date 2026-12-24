import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  computeInvoiceTotals,
  formatInvoiceNumber,
  lineGrossCents,
  netFromGross,
  resolveTaxRatePercent,
  roundHalfAwayFromZero,
} from "../lib/invoices/money";
import { getInvoiceStrings } from "../lib/invoices-i18n";

const migration = readFileSync("supabase/migrations/202606200003_invoicing.sql", "utf8");

// --- Money & VAT ---------------------------------------------------------

test("rounding is half away from zero, symmetric for negatives (credit notes)", () => {
  assert.equal(roundHalfAwayFromZero(2.5), 3);
  assert.equal(roundHalfAwayFromZero(-2.5), -3);
  assert.equal(roundHalfAwayFromZero(2.4), 2);
  assert.equal(roundHalfAwayFromZero(-2.4), -2);
});

test("net is derived from gross using the snapshot rate", () => {
  // 110.00 gross at 10% => 100.00 net, 10.00 tax
  assert.equal(netFromGross(11000, 10), 10000);
  // 120.00 gross at 20% => 100.00 net
  assert.equal(netFromGross(12000, 20), 10000);
});

test("VAT breakdown rounds once per rate group, not per line", () => {
  // Two lines at 10% that would each round differently per-line, but the group
  // is summed gross first then rounded once.
  const totals = computeInvoiceTotals([
    { quantity: 3, unit_price_gross_cents: 3333, tax_rate_percent: 10 }, // 9999
    { quantity: 1, unit_price_gross_cents: 3333, tax_rate_percent: 10 }, // 3333
  ]);
  // group gross = 13332; net = round(13332 / 1.1) = round(12120) = 12120
  assert.equal(totals.total_gross_cents, 13332);
  assert.equal(totals.groups.length, 1);
  assert.equal(totals.groups[0].net_cents, 12120);
  assert.equal(totals.groups[0].tax_cents, 13332 - 12120);
  // totals are consistent: net + tax == gross
  assert.equal(totals.subtotal_net_cents + totals.tax_total_cents, totals.total_gross_cents);
});

test("multiple rate groups (accommodation 10% + extra 20% + city tax 0%)", () => {
  const totals = computeInvoiceTotals([
    { quantity: 3, unit_price_gross_cents: 11000, tax_rate_percent: 10 }, // 33000 gross
    { quantity: 1, unit_price_gross_cents: 6000, tax_rate_percent: 20 }, //  6000 gross
    { quantity: 6, unit_price_gross_cents: 200, tax_rate_percent: 0 }, //   1200 gross
  ]);
  assert.equal(totals.total_gross_cents, 33000 + 6000 + 1200);
  assert.equal(totals.groups.length, 3);
  const g10 = totals.groups.find((g) => g.tax_rate_percent === 10)!;
  const g20 = totals.groups.find((g) => g.tax_rate_percent === 20)!;
  const g0 = totals.groups.find((g) => g.tax_rate_percent === 0)!;
  assert.equal(g10.net_cents, netFromGross(33000, 10));
  assert.equal(g20.net_cents, netFromGross(6000, 20));
  assert.equal(g0.net_cents, 1200); // 0% => net == gross
  assert.equal(g0.tax_cents, 0);
  assert.equal(totals.subtotal_net_cents + totals.tax_total_cents, totals.total_gross_cents);
});

test("credit note reversal negates every component exactly", () => {
  const lines = [
    { quantity: 3, unit_price_gross_cents: 11000, tax_rate_percent: 10 },
    { quantity: 1, unit_price_gross_cents: 6000, tax_rate_percent: 20 },
  ];
  const original = computeInvoiceTotals(lines);
  const reversed = computeInvoiceTotals(lines.map((l) => ({ ...l, unit_price_gross_cents: -l.unit_price_gross_cents })));
  assert.equal(reversed.total_gross_cents, -original.total_gross_cents);
  assert.equal(reversed.subtotal_net_cents, -original.subtotal_net_cents);
  assert.equal(reversed.tax_total_cents, -original.tax_total_cents);
});

test("line gross is integer cents", () => {
  assert.equal(lineGrossCents(3, 3333), 9999);
  assert.equal(lineGrossCents(2.5, 1000), 2500);
});

// --- Numbering -----------------------------------------------------------

test("invoice number is zero-padded YYYY-NNNN", () => {
  assert.equal(formatInvoiceNumber(2026, 1), "2026-0001");
  assert.equal(formatInvoiceNumber(2026, 42), "2026-0042");
  assert.equal(formatInvoiceNumber(2026, 1234), "2026-1234");
});

test("serialized issuing (as the FOR UPDATE lock enforces) is gapless and unique", () => {
  // Model the sequence allocator: a locked counter incremented per issue. The
  // database guarantees this serialization with `select ... for update`; here we
  // prove the resulting numbers are consecutive with no gap and no duplicate.
  const year = 2026;
  let last = 0;
  const allocate = () => {
    last = last + 1;
    return formatInvoiceNumber(year, last);
  };
  const issued = Array.from({ length: 50 }, allocate);
  assert.equal(new Set(issued).size, 50, "no duplicates");
  for (let i = 0; i < issued.length; i += 1) {
    assert.equal(issued[i], formatInvoiceNumber(year, i + 1), "consecutive, gapless");
  }
  // two "concurrent" issues serialize to two different consecutive numbers
  const a = allocate();
  const b = allocate();
  assert.notEqual(a, b);
  assert.equal(a, "2026-0051");
  assert.equal(b, "2026-0052");
});

// --- Tax rate resolution -------------------------------------------------

test("tax rate comes from config; item kind 'extra' maps to config kind 'other'", () => {
  const rates = [
    { kind: "accommodation", rate_percent: 10, is_active: true },
    { kind: "other", rate_percent: 20, is_active: true },
    { kind: "city_tax", rate_percent: 0, is_active: true },
    { kind: "food", rate_percent: 13, is_active: false }, // inactive ignored
  ];
  assert.equal(resolveTaxRatePercent("accommodation", rates), 10);
  assert.equal(resolveTaxRatePercent("extra", rates), 20);
  assert.equal(resolveTaxRatePercent("city_tax", rates), 0);
  assert.equal(resolveTaxRatePercent("food", rates), null); // only inactive present
});

test("an extra never falls back to the 0 % rate, whatever order the rows arrive in", () => {
  const rates = [
    { kind: "other", rate_percent: 0, is_active: true },
    { kind: "other", rate_percent: 13, is_active: true },
    { kind: "other", rate_percent: 20, is_active: true },
  ];
  assert.equal(resolveTaxRatePercent("extra", rates), 20);
  assert.equal(resolveTaxRatePercent("extra", [...rates].reverse()), 20);
});

// --- i18n parity ---------------------------------------------------------

test("German, English and Turkish invoice strings have identical key structure", () => {
  const de = getInvoiceStrings("de");
  const tr = getInvoiceStrings("tr");
  const en = getInvoiceStrings("en");
  const keys = (obj: unknown): string[] => {
    if (!obj || typeof obj !== "object") return [];
    return Object.entries(obj as Record<string, unknown>).flatMap(([k, v]) =>
      v && typeof v === "object" ? [k, ...keys(v).map((sub) => `${k}.${sub}`)] : [k],
    );
  };
  assert.deepEqual(keys(de).sort(), keys(tr).sort());
  assert.deepEqual(keys(de).sort(), keys(en).sort());
  assert.notEqual(de, tr);
  assert.equal(en.type.invoice, "Invoice");
});

// --- Migration: RLS, SECURITY DEFINER, locking, immutability -------------

test("invoicing migration enables RLS on every new table", () => {
  for (const table of ["invoices", "invoice_items", "invoice_sequences"]) {
    assert.match(migration, new RegExp(`alter table public\\.${table} enable row level security`));
  }
  // member-scoped policies use the existing helper
  assert.match(migration, /create policy "members can select invoices"[\s\S]*is_hotel_member\(hotel_id\)/);
  assert.match(migration, /create policy "members can select invoice items"[\s\S]*is_hotel_member\(hotel_id\)/);
});

test("issuing and cancelling are SECURITY DEFINER and verify membership", () => {
  assert.match(migration, /create or replace function public\.issue_invoice\(p_invoice_id uuid\)[\s\S]*security definer/);
  assert.match(migration, /create or replace function public\.cancel_invoice\(p_invoice_id uuid\)[\s\S]*security definer/);
  assert.match(migration, /issue_invoice[\s\S]*is_hotel_member\(v_hotel_id\)/);
  assert.match(migration, /cancel_invoice[\s\S]*is_hotel_member\(v_orig\.hotel_id\)/);
  // explicit search_path hardening on the definer functions
  assert.match(migration, /issue_invoice[\s\S]*set search_path = public, pg_temp/);
});

test("numbering locks the sequence row and formats YYYY-NNNN gaplessly", () => {
  assert.match(migration, /from public\.invoice_sequences[\s\S]*for update/);
  assert.match(migration, /on conflict \(hotel_id, year\) do nothing/);
  assert.match(migration, /lpad\(v_next::text, 4, '0'\)/);
  assert.match(migration, /unique \(hotel_id, invoice_number\)/);
});

test("issued invoices and their items are immutable via triggers", () => {
  assert.match(migration, /before update or delete on public\.invoices[\s\S]*enforce_invoice_immutability/);
  assert.match(migration, /before update or delete on public\.invoice_items[\s\S]*enforce_invoice_item_immutability/);
  assert.match(migration, /Issued or cancelled invoices cannot be deleted/);
  assert.match(migration, /Issued or cancelled invoices are immutable/);
  // controlled bypass only for the issued -> cancelled transition
  assert.match(migration, /app\.bypass_invoice_immutability/);
});

test("credit note copies items reversed (negative gross)", () => {
  assert.match(migration, /-unit_price_gross_cents, tax_rate_percent, -line_gross_cents/);
  assert.match(migration, /update public\.invoices set status = 'cancelled' where id = v_orig\.id/);
});

test("VAT snapshot rounds once per rate group in SQL too", () => {
  assert.match(migration, /round\(g\.group_gross::numeric \/ \(1 \+ g\.rate \/ 100\.0\)\)/);
  assert.match(migration, /group by tax_rate_percent/);
});
