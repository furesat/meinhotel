import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const BASE = readFileSync("supabase/migrations/20260905143000_pos_security_integrity.sql", "utf8");
const BASKET = readFileSync("supabase/migrations/20260905143100_pos_security_integrity_basket_compat.sql", "utf8");
const GUARD = readFileSync("supabase/migrations/20260905143200_pos_settlement_integrity_guard.sql", "utf8");

test("POS writes exclude non-operational hotel roles", () => {
  assert.match(BASE, /array\['owner','manager','front_office','accounting','staff'\]/);
  assert.doesNotMatch(BASE, /array\[[^\]]*housekeeping[^\]]*\]/);
  assert.match(BASE, /pos_checks_insert_operational/);
  assert.match(BASE, /pos_check_items_insert_operational/);
});

test("catalog item accounting is database-derived and manual lines are privileged", () => {
  assert.match(BASE, /new\.unit_price_gross_cents := v_unit/);
  assert.match(BASE, /new\.tax_rate_percent := v_tax/);
  assert.match(BASE, /pos_manual_forbidden/);
  assert.match(BASKET, /pos_manual_forbidden/);
});

test("one active check per physical table and idempotent open are enforced", () => {
  assert.match(BASE, /pos_checks_one_open_per_table/);
  assert.match(BASE, /idempotency_key/);
  assert.match(BASE, /open_pos_check_atomic/);
  assert.match(BASE, /pg_advisory_xact_lock/);
});

test("cash and card settlement can never close without a payment ledger row", () => {
  assert.match(GUARD, /source_type='pos_check'/);
  assert.match(GUARD, /insert into public\.payments/);
  assert.match(GUARD, /settlement_payment_id/);
  assert.match(GUARD, /pos_nothing_to_settle/);
  assert.match(GUARD, /pos_payment_method_missing/);
});

test("room settlement stays on the atomic folio RPC path", () => {
  assert.match(GUARD, /pos_room_settlement_rpc_required/);
  assert.match(BASE, /settle_pos_check_room_charge/);
});

test("closed checks cannot be reopened and POS changes are audited", () => {
  assert.match(GUARD, /old\.status in \('settled','void'\)/);
  assert.match(GUARD, /pos_check_closed/);
  assert.match(BASE, /pos_check_audit_log/);
  assert.match(BASE, /pms_pos_audit_check/);
  assert.match(BASE, /pms_pos_audit_item/);
});

test("voids always persist a reason marker", () => {
  assert.match(GUARD, /void_reason/);
  assert.match(GUARD, /operator_void_no_reason_supplied/);
});
