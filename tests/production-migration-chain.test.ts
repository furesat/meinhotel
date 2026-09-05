import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";

const migrationPath = path.join(
  process.cwd(),
  "supabase",
  "migrations",
  "20260801130000_verify_pricing_production_deployment.sql",
);
const sql = readFileSync(migrationPath, "utf8");

test("production verification pins every dependency missing after 20260722130000", () => {
  const required = [
    "save_pos_basket",
    "rate_plan_groups",
    "agency_contracts",
    "agency_contract_scopes",
    "contract_rate_periods",
    "contract_child_price_rules",
    "commercial_pricing_audit",
    "reservation_occupants",
    "pms_assert_structured_occupants",
    "update_pms_reservation_occupants",
    "reservation_pricing",
    "reservation_night_prices",
    "post_full_reservation_stay",
    "reservation_pricing_snapshots",
    "pms_commit_reservation_pricing_internal",
    "pms_create_reservation_with_pricing_internal",
    "pms_pricing_snapshot_append_only",
  ];

  for (const sentinel of required) {
    assert.match(sql, new RegExp(sentinel), `verification must assert ${sentinel}`);
  }
});

test("production verification pins capability and reference-RLS hardening", () => {
  for (const token of [
    "pos_atomic_basket capability v2",
    "reservation_occupant_context capability v2",
    "reservation_occupant_editing capability v1",
    "agencies_insert_mgr",
    "payment_methods_insert_mgr",
    "tax_rates_insert_mgr",
  ]) {
    assert.match(sql, new RegExp(token), `verification must preserve ${token}`);
  }
});

test("production verification repairs the exact 42703 trigger defect", () => {
  assert.match(
    sql,
    /create trigger touch_reservation_night_prices_updated_at[\s\S]*execute function public\.touch_reservation_night_prices_updated_at\(\)/,
  );
  assert.match(sql, /updated_by/);
  assert.match(sql, /every night UPDATE would abort with 42703/);
});

test("trusted pricing commit remains unreachable from browser roles", () => {
  assert.match(sql, /array\['anon','authenticated'\]/);
  assert.match(sql, /has_function_privilege\(v_role,r\.oid,'EXECUTE'\)/);
  assert.match(sql, /trusted pricing RPCs must be service-role only/);
});
