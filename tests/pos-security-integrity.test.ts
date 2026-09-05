import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const BASE = readFileSync("supabase/migrations/20260905143000_pos_security_integrity.sql", "utf8");
const COMPAT = readFileSync("supabase/migrations/20260905143100_pos_security_integrity_basket_compat.sql", "utf8");
const SECURITY = readFileSync("supabase/migrations/20260905143200_pos_settlement_trigger_security.sql", "utf8");
const ALL = `${BASE}\n${COMPAT}\n${SECURITY}`;

test("broad any-member POS mutation policies are removed", () => {
  assert.match(BASE, /drop policy if exists "hotel members manage pos checks"/);
  assert.match(BASE, /drop policy if exists "hotel members manage pos check items"/);
  assert.match(BASE, /array\['owner','manager','front_office','accounting','staff'\]/);
  assert.doesNotMatch(BASE, /array\[[^\]]*housekeeping[^\]]*\]/);
});

test("one active table check and POS audit trail are database-enforced", () => {
  assert.match(BASE, /pos_checks_one_open_table_unique/);
  assert.match(BASE, /where status='open'/);
  assert.match(BASE, /create table if not exists public\.pos_audit_log/);
  assert.match(BASE, /create trigger pos_audit_check_write/);
  assert.match(BASE, /create trigger pos_audit_item_write/);
});

test("cash/card settlement writes a payment target atomically", () => {
  assert.match(BASE, /add column if not exists pos_check_id uuid/);
  assert.match(BASE, /payments_hotel_pos_check_fkey/);
  assert.match(BASE, /insert into public\.payments/);
  assert.match(BASE, /pos-settlement:/);
  assert.match(SECURITY, /alter function public\.pos_guard_check_write\(\) security definer/);
  assert.match(SECURITY, /revoke all on function public\.pos_guard_check_write\(\)/);
});

test("room settlement cannot be marked settled before its folio posting exists", () => {
  assert.match(BASE, /pos_room_settlement_requires_folio/);
  assert.match(BASE, /f\.source='pos'/);
  assert.match(BASE, /f\.external_ref=new\.id::text/);
});

test("product money/accounting is server-derived and manual price is manager-only", () => {
  assert.match(COMPAT, /select \* into v_prod from public\.products/);
  assert.match(COMPAT, /new\.description:=coalesce/);
  assert.match(COMPAT, /new\.tax_rate_percent:=v_rate/);
  assert.match(COMPAT, /pos_manual_forbidden/);
  assert.match(COMPAT, /array\['owner','manager'\]/);
});

test("closed checks freeze item mutations", () => {
  assert.match(ALL, /if v_check\.status<>'open' then raise exception 'pos_check_not_open'/);
});
