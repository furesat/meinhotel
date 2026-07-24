import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const FILE = "supabase/migrations/20260724120000_commercial_pricing_core.sql";

test("commercial pricing migration is additive, idempotent, tenant-safe and fail-closed", async () => {
  const sql = await readFile(FILE, "utf8");
  for (const token of [
    // new tables
    "create table if not exists public.rate_plan_groups",
    "create table if not exists public.rate_plan_agencies",
    "create table if not exists public.agency_commercial_profiles",
    "create table if not exists public.agency_contracts",
    "create table if not exists public.agency_contract_scopes",
    "create table if not exists public.contract_rate_periods",
    "create table if not exists public.contract_child_price_rules",
    "create table if not exists public.commercial_pricing_audit",
    // rate_plans evolved into a price code (additive columns)
    "add column if not exists group_id",
    "add column if not exists price_source",
    "add column if not exists exchange_rate_type",
    // same-hotel composite FKs (cross-tenant safety) — new + existing targets
    "REFERENCES public.agencies (hotel_id, id)",
    "REFERENCES public.rate_plans (hotel_id, id)",
    "REFERENCES public.agency_contracts (hotel_id, id)",
    "REFERENCES public.room_types (hotel_id, id)",
    "REFERENCES public.board_types (hotel_id, id)",
    "REFERENCES public.age_bands (hotel_id, id)",
    // safe multi-plan backfill: default only when exactly one legacy plan
    "count(*) over (partition by rp.hotel_id, rp.agency_id) = 1) as is_default",
    "backfill_default_conflict",
    // one-default index created AFTER the backfill
    "rate_plan_agencies_one_default_per_agency",
    // role-aware fail-closed RLS on writes (owner/manager only)
    "has_hotel_role(hotel_id, array[",
    // existing rate tables hardened (broad member-write removed)
    'drop policy if exists "members can insert %1$s"',
    // trusted append-only audit — no insert policy, definer writer stamps auth.uid()
    "record_commercial_pricing_audit",
    "user_id, correlation_key)",
    "auth.uid(), p_correlation_key)",
    // scope validation trigger
    "validate_agency_contract_scope",
    // nullable occupancy + draft approval (missing vs zero)
    "contract_rate_periods_approval_check",
  ]) {
    assert.ok(sql.includes(token), `missing: ${token}`);
  }
  // Removed duplicate commercial columns (reuse canonical is_refundable/board/rate).
  assert.doesNotMatch(sql, /add column if not exists refundable\b/);
  assert.doesNotMatch(sql, /add column if not exists default_board_type_id\b/);
  assert.doesNotMatch(sql, /add column if not exists default_rate_type_id\b/);
  // No broad authenticated audit INSERT policy remains.
  assert.doesNotMatch(sql, /create policy "commercial_pricing_audit_insert"/);
  // Must NOT use the PG15-only column-list nullify-on-delete syntax.
  assert.doesNotMatch(sql, /on delete set null\s*\(/i);
});
