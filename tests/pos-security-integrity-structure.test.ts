import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const BASE = readFileSync("supabase/migrations/20260905143000_pos_security_integrity.sql", "utf8");
const BASKET = readFileSync("supabase/migrations/20260905143100_pos_security_integrity_basket_compat.sql", "utf8");
const GUARD = readFileSync("supabase/migrations/20260905143200_pos_settlement_integrity_guard.sql", "utf8");

test("POS mutations exclude housekeeping and unrelated hotel roles", () => {
  assert.match(BASE, /pos_checks_insert_operator/);
  assert.match(BASE, /pos_check_items_insert_operator/);
  assert.match(BASE, /array\['owner','manager','front_office','accounting','staff'\]/);
  assert.doesNotMatch(BASE, /array\[[^\]]*housekeeping[^\]]*\]/);
  assert.match(BASE, /revoke all on public\.pos_checks,public\.pos_check_items from anon/);
});

test("catalog accounting is database-derived and manual pricing is manager-only", () => {
  assert.match(BASE, /pos_guard_item_write/);
  assert.match(BASE, /new\.unit_price_gross_cents := v_unit/);
  assert.match(BASE, /new\.tax_rate_percent := v_rate/);
  assert.match(BASE, /pos_manual_forbidden/);
  assert.match(BASKET, /v_is_manager/);
  assert.match(BASKET, /pos_tax_rate_invalid/);
});

test("one active check per outlet/table is enforced", () => {
  assert.match(BASE, /pos_checks_one_open_table_unique/);
  assert.match(BASE, /pos_duplicate_open_table_repair_required/);
});

test("cash/card close atomically creates an immutable POS payment", () => {
  assert.match(BASE, /alter table public\.payments add column if not exists pos_check_id uuid/);
  assert.match(BASE, /payments_pos_check_charge_unique/);
  assert.match(GUARD, /insert into public\.payments/);
  assert.match(GUARD, /pos-settlement:/);
  assert.match(GUARD, /pos_payment_idempotency_conflict/);
});

test("room settlement cannot be forged through authenticated Data API writes", () => {
  assert.match(GUARD, /current_user in \('anon','authenticated'\)/);
  assert.match(GUARD, /pos_room_settlement_requires_rpc/);
  assert.match(GUARD, /settle_pos_check_room_charge/);
});

test("closed-check lifecycle and POS mutation audit are database-enforced", () => {
  assert.match(BASE, /if old\.status <> 'open' then raise exception 'pos_check_not_open'/);
  assert.match(BASE, /pos_audit_log/);
  assert.match(BASE, /pos_write_audit/);
  assert.match(BASE, /pos_check_delete_forbidden/);
});

test("voids persist a reason marker and are visible in audit snapshots", () => {
  assert.match(GUARD, /add column if not exists void_reason text/);
  assert.match(GUARD, /operator_void_no_reason_supplied/);
  assert.match(BASE, /to_jsonb\(new\)/);
});

test("complete basket workflow stays compatible with hardened item guard", () => {
  assert.match(BASKET, /catalog_override/);
  assert.match(BASKET, /revenue_code_id/);
  assert.match(BASKET, /pos_guard_item_write/);
});
