// Review round 4, item 6: EVERY reservation-invoice creation path must persist
// its header + items through create_reservation_invoice_atomic. A direct
// `invoices` insert is a regression (it can leave an orphan draft, and it skips
// the RPC's server-side amount validation).
//
// The executable proof that the RPC itself is atomic, validating and retryable
// lives in the real-PostgreSQL suite (supabase/tests/commercial_pricing.sql,
// CP17/CP19/CP20). This test guards the APPLICATION wiring, and does it
// structurally — it discovers every function that creates a reservation-scoped
// invoice rather than hard-coding today's two, so a newly added path fails here.

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const SOURCE = readFileSync("server/actions/invoices.ts", "utf8");

/** Split the module into `{ name, body }` blocks, one per top-level function. */
function functionBlocks(source: string): { name: string; body: string }[] {
  const re = /(?:export\s+)?async\s+function\s+([A-Za-z0-9_]+)\s*\(/g;
  const starts: { name: string; index: number }[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(source))) starts.push({ name: m[1], index: m.index });
  return starts.map((s, i) => ({
    name: s.name,
    body: source.slice(s.index, i + 1 < starts.length ? starts[i + 1].index : source.length),
  }));
}

const BLOCKS = functionBlocks(SOURCE);

/** A function creates a reservation invoice if it inserts/creates an invoice
 *  bound to a reservation_id. */
function createsReservationInvoice(body: string): boolean {
  const insertsInvoice = /from\("invoices"\)[\s\S]{0,80}\.insert\(/.test(body);
  const callsAtomicRpc = /create_reservation_invoice_atomic/.test(body);
  return (insertsInvoice || callsAtomicRpc) && /reservation_id/.test(body);
}

test("the module exposes the expected reservation-invoice creation paths", () => {
  const names = BLOCKS.filter((b) => createsReservationInvoice(b.body)).map((b) => b.name).sort();
  // Both known paths must be present; if a path is renamed or removed this fails
  // loudly rather than silently reducing coverage.
  assert.ok(names.includes("createInvoiceFromReservation"), `missing normal path, found: ${names.join(", ")}`);
  assert.ok(names.includes("createDraftInvoiceForReservation"), `missing bulk path, found: ${names.join(", ")}`);
});

test("every reservation-invoice creation path uses the atomic RPC", () => {
  for (const block of BLOCKS) {
    if (!createsReservationInvoice(block.body)) continue;
    assert.match(
      block.body,
      /create_reservation_invoice_atomic/,
      `${block.name} must create its invoice through create_reservation_invoice_atomic`,
    );
  }
});

test("no reservation-invoice path inserts an invoice header directly", () => {
  for (const block of BLOCKS) {
    if (!createsReservationInvoice(block.body)) continue;
    assert.doesNotMatch(
      block.body,
      /from\("invoices"\)[\s\S]{0,80}\.insert\(/,
      `${block.name} must not insert an invoice header directly (orphan-draft risk)`,
    );
  }
});

test("no reservation-invoice path inserts invoice items directly", () => {
  for (const block of BLOCKS) {
    if (!createsReservationInvoice(block.body)) continue;
    assert.doesNotMatch(
      block.body,
      /from\("invoice_items"\)[\s\S]{0,80}\.insert\(/,
      `${block.name} must not insert invoice items directly (invoice_id/hotel_id are NOT NULL)`,
    );
  }
});

test("reservation-invoice paths never surface a raw database message", () => {
  for (const block of BLOCKS) {
    if (!createsReservationInvoice(block.body)) continue;
    // The RPC's typed markers are mapped through toSafeErrorMessage.
    assert.match(block.body, /toSafeErrorMessage/, `${block.name} must map RPC errors to a safe message`);
    assert.doesNotMatch(
      block.body,
      /rpcError\?\.message/,
      `${block.name} must not echo the raw PostgreSQL message`,
    );
  }
});

test("the atomic RPC contract is mirrored by the migration", () => {
  const sql = readFileSync("supabase/migrations/20260724120000_commercial_pricing_core.sql", "utf8");
  // The line total is recomputed in NUMERIC and range-checked before any
  // narrowing cast, so neither overflow nor a raw cast error can escape.
  assert.match(sql, /v_line := round\(v_qty \* v_unit\);/);
  assert.match(sql, /line_total_out_of_range/);
  assert.match(sql, /line_total_mismatch/);
  // Every reservation invoice is created under an operation key.
  assert.match(sql, /p_idempotency_key text/);
  assert.match(sql, /pms_txn_idem_claim/);
  // Canonical invoice item kinds are validated in the database, not just the app.
  assert.match(sql, /'accommodation','food','extra','city_tax'/);
});
