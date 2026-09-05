import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const workspace = readFileSync("app/(app)/dashboard/rates/commercial/page.tsx", "utf8");
const actions = readFileSync("server/actions/commercial-pricing-admin.ts", "utf8");
const agencies = readFileSync("server/actions/commercial-agencies.ts", "utf8");
const migration = readFileSync("supabase/migrations/20260905130000_commercial_pricing_admin_workspace.sql", "utf8");
const legacy = readFileSync("app/(app)/dashboard/rates/rate-plans/page.tsx", "utf8");
const ratesHome = readFileSync("app/(app)/dashboard/rates/page.tsx", "utf8");

test("commercial workspace exposes one agency → price code → contract → period path", () => {
  for (const token of [
    "agency_commercial_profiles",
    "rate_plan_agencies",
    "agency_contracts",
    "contract_rate_periods",
    "commercial_pricing_audit",
    "saveCommercialAgencyAction",
    "saveCommercialPriceCodeAction",
    "saveAgencyContractAction",
    "saveContractRatePeriodAction",
  ]) {
    assert.match(workspace, new RegExp(token), `workspace must include ${token}`);
  }
});

test("legacy rate-plan editor can no longer write the single agency_id model", () => {
  assert.match(legacy, /redirect\("\/dashboard\/rates\/commercial\?tab=price-codes"\)/);
  assert.doesNotMatch(legacy, /name="agency_id"/);
  assert.doesNotMatch(legacy, /updateRatePlan|createRatePlan/);
  assert.match(ratesHome, /Commercial Pricing/);
  assert.doesNotMatch(ratesHome, /\["Rate Plans",\s*"\/dashboard\/rates\/rate-plans"\]/);
});

test("price-code action uses the atomic canonical M:N RPC", () => {
  assert.match(actions, /rpc\("save_commercial_price_code_admin"/);
  assert.match(actions, /formData\.getAll\("agency_ids"\)/);
  assert.match(actions, /default_agency_id/);
  assert.doesNotMatch(actions, /from\("rate_plans"\)\.update[\s\S]*agency_id/);
});

test("atomic RPC validates tenant, duplicates and default before writing", () => {
  for (const token of [
    "has_hotel_role(p_hotel_id, array['owner','manager'])",
    "pricing_agency_links_duplicate",
    "pricing_agency_default_invalid",
    "pricing_agency_invalid",
    "delete from public.rate_plan_agencies",
    "agency_id=null",
  ]) {
    assert.ok(migration.includes(token), `migration must preserve ${token}`);
  }
  assert.match(migration, /grant execute on function public\.save_commercial_price_code_admin[\s\S]*to authenticated/);
  assert.match(migration, /revoke all on function public\.save_commercial_price_code_admin[\s\S]*from public, anon, service_role/);
});

test("all commercial writes are server permission gated", () => {
  assert.match(agencies, /requireHotelPermission\(hotel\.id, "agency\.manage"\)/);
  for (const permission of ["rates.manage", "agency.manage", "contract.manage", "contract.approve"]) {
    assert.ok(actions.includes(`adminContext("${permission}")`), `${permission} gate must be used`);
  }
});

test("contract approval keeps the audited database state machine", () => {
  assert.match(actions, /rpc\("approve_agency_contract"/);
  assert.match(actions, /target: z\.enum\(\["approved", "active", "inactive", "archived"\]\)/);
  assert.doesNotMatch(actions, /status:\s*"approved"/);
});
