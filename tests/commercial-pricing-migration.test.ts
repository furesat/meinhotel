import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const FILE = "supabase/migrations/20260724120000_commercial_pricing_core.sql";

test("commercial pricing migration is additive, idempotent and tenant-safe", async () => {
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
    "add column if not exists commission_type",
    "add column if not exists exchange_rate_type",
    // same-hotel composite FKs (cross-tenant safety)
    "REFERENCES public.agencies (hotel_id, id)",
    "REFERENCES public.rate_plans (hotel_id, id)",
    "REFERENCES public.agency_contracts (hotel_id, id)",
    // backfill of the legacy single-agency link
    "insert into public.rate_plan_agencies",
    "where rp.agency_id is not null",
    // one active default price code per agency
    "rate_plan_agencies_one_default_per_agency",
    // role-aware fail-closed RLS on writes (owner/manager only)
    "has_hotel_role(hotel_id, array[",
    // append-only audit (select gated to owner/manager/accounting; no upd/del policy)
    "commercial_pricing_audit_insert",
    "array['owner','manager','accounting']",
  ]) {
    assert.ok(sql.includes(token), `missing: ${token}`);
  }
  // Must NOT use the PG15-only ON DELETE SET NULL (col) syntax.
  assert.doesNotMatch(sql, /on delete set null\s*\(/i);
});
