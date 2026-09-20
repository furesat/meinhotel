// Real integration proof for the atomic COMPLETE-BASKET Bar POS RPC
// (save_pos_basket, migration 20260722140000). Source/unit tests cannot prove
// all-or-nothing rollback across catalog + manual + notes, RPC manual-line role
// gating, real note storage, registry idempotency bound to the whole basket, or
// concurrency — this drives an ACTUAL PostgreSQL instance:
//
//   1. resets a throwaway database (drops public + auth schemas)
//   2. applies the Supabase-like bootstrap, EVERY migration, grants and the seed
//   3. runs supabase/tests/pos_atomic_basket.sql — DO-blocks BASKET 1..20
//   4. fires two concurrent identical baskets and asserts ONE item set
//
// Requires `psql` on PATH and a SUPERUSER connection in PMS_TEST_DATABASE_URL (a
// throwaway database — its public/auth schemas are dropped). When either is
// missing the whole suite SKIPS, so `npm test` stays green without a DB. A skip
// is NOT a pass — see the PR report for how these are counted.
//
//   PMS_TEST_DATABASE_URL='postgresql://postgres@127.0.0.1:5432/pms_test' npm test

import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import path from "node:path";

const URL = process.env.PMS_TEST_DATABASE_URL;
const MIGRATIONS = path.join(process.cwd(), "supabase", "migrations");
const HARNESS = path.join(process.cwd(), "supabase", "tests", "harness");
const BASKET_SQL = path.join(process.cwd(), "supabase", "tests", "pos_atomic_basket.sql");

const HA = "aaaaaaaa-0000-0000-0000-00000000000a";
const U1 = "11111111-0000-0000-0000-000000000001";

function havePsql(): boolean {
  try {
    execFileSync("psql", ["--version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}
function psqlFile(file: string) {
  execFileSync("psql", ["-v", "ON_ERROR_STOP=1", "-q", URL as string, "-f", file], { stdio: "pipe" });
}
function psql(sql: string): string {
  return execFileSync("psql", ["-v", "ON_ERROR_STOP=1", "-qAt", URL as string, "-c", sql], { encoding: "utf8" });
}
function spawnPsql(sql: string): Promise<{ code: number | null; out: string; err: string }> {
  return new Promise((resolve) => {
    const p = spawn("psql", ["-v", "ON_ERROR_STOP=1", "-qAt", URL as string, "-c", sql]);
    let out = "";
    let err = "";
    p.stdout.on("data", (d) => (out += d.toString()));
    p.stderr.on("data", (d) => (err += d.toString()));
    p.on("exit", (code) => resolve({ code, out: out.trim(), err: err.trim() }));
    p.on("error", (e) => resolve({ code: 1, out, err: err + String(e) }));
  });
}
const ALL_MIGRATIONS = () => readdirSync(MIGRATIONS).filter((n) => n.endsWith(".sql")).sort();
const CORRECTION = "20260723120000_pos_atomic_basket_accounting_correction.sql";
const ORIGINAL_BASKET = "20260722140000_pos_atomic_basket.sql";

// Apply bootstrap + migrations UP TO (and including) `lastMigration`, grants, seed.
function applyHarnessUpTo(lastMigration: string) {
  psql("drop schema if exists public cascade; create schema public; drop schema if exists auth cascade; drop schema if exists storage cascade;");
  psqlFile(path.join(HARNESS, "bootstrap.sql"));
  for (const f of ALL_MIGRATIONS()) {
    psqlFile(path.join(MIGRATIONS, f));
    if (f === lastMigration) break;
  }
  psql("grant all on all tables in schema public to anon, authenticated, service_role;");
  psql("grant all on all sequences in schema public to anon, authenticated, service_role;");
  psqlFile(path.join(HARNESS, "seed.sql"));
}
// Path B: a FRESH database runs every migration in sequence (original then correction).
function applyHarness() {
  applyHarnessUpTo(ALL_MIGRATIONS()[ALL_MIGRATIONS().length - 1]);
}

const run = URL && havePsql() ? test : test.skip;

run("save_pos_basket DO-block suite (BASKET 1..19)", () => {
  applyHarness();
  const res = spawnSync("psql", ["-v", "ON_ERROR_STOP=1", URL as string, "-f", BASKET_SQL], { encoding: "utf8" });
  const output = `${res.stdout ?? ""}${res.stderr ?? ""}`;
  assert.equal(res.status, 0, `psql exited ${res.status}:\n${output}`);
  assert.match(output, /ALL POS-BASKET DO-BLOCK TESTS COMPLETED/);
  assert.match(output, /PASS BASKET1 catalog-only atomic, staff allowed, server price\+tax/);
  assert.match(output, /PASS BASKET2 catalog_override retains product_id \+ server-derived accounting/);
  assert.match(output, /PASS BASKET3 catalog_override forbidden for staff rolls back the whole basket/);
  assert.match(output, /PASS BASKET4 manual line derives tax \+ department from the revenue code/);
  assert.match(output, /PASS BASKET5\.\.11 manual revenue-code \/ accounting rejection matrix/);
  assert.match(output, /PASS BASKET12 intentional configured 0% rate accepted/);
  assert.match(output, /PASS BASKET13 same key \+ changed override price → conflict/);
  assert.match(output, /PASS BASKET14 overlong combined check note rolls back all changes/);
  assert.match(output, /PASS BASKET15 malformed casts \+ forbidden fields → typed errors \(no raw 22P02\)/);
  assert.match(output, /PASS BASKET16 complete basket commits atomically/);
  assert.match(output, /PASS BASKET17 housekeeping rejected/);
  assert.match(output, /PASS BASKET18 same key \+ same basket → one insert, replay ids/);
  assert.match(output, /PASS BASKET19 manager allowed to post override \+ manual lines/);
});

run("BASKET-CONC: two concurrent identical baskets create ONE item set", async () => {
  applyHarness();
  const outlet = "0a000009-0000-0000-0000-000000000009";
  const product = "a2000009-0000-0000-0000-000000000009";
  const check = "fc000099-0000-0000-0000-000000000099";
  psql(
    // Fixture writes must carry the seeded owner through the POS guards.
    `select set_config('request.jwt.claim.sub','${U1}',true);` +
    `insert into public.pos_outlets (id,hotel_id,code,name,active) values ('${outlet}','${HA}','BAR','Bar',true);` +
      `insert into public.products (id,hotel_id,code,name,kind,unit_price_gross_cents,price_gross_cents,is_active) values ('${product}','${HA}','BEER','Efes','extra',600,600,true);` +
      `insert into public.pos_checks (id,hotel_id,outlet_id,status) values ('${check}','${HA}','${outlet}','open');`,
  );
  const call = () =>
    spawnPsql(
      `select set_config('request.jwt.claim.sub','${U1}',false);` +
        `select public.save_pos_basket('${HA}','${check}','[{"kind":"catalog","product_id":"${product}","quantity":1}]'::jsonb,'bsk-conc');`,
    );
  const [a, b] = await Promise.all([call(), call()]);
  assert.equal(a.code, 0, `first concurrent call failed: ${a.err}`);
  assert.equal(b.code, 0, `second concurrent call failed: ${b.err}`);
  const items = psql(`select count(*) from public.pos_check_items where check_id='${check}';`).trim();
  assert.equal(items, "1", "exactly one item inserted for two concurrent identical baskets");
  const reg = psql(`select count(*) from public.financial_txn_idempotency where operation_type='save_pos_basket' and idempotency_key='bsk-conc';`).trim();
  assert.equal(reg, "1", "exactly one registry row for the shared key");
});

// ── Upgrade path A: a DB that ALREADY has the buggy original 20260722140000,
// then applies ONLY the forward correction, ends up with the corrected model.
// Discriminator: the `catalog_override` kind is UNKNOWN to the original (rejected)
// and accepted by the correction — proving the function was replaced in place.
run("upgrade path A: original 20260722140000 → apply correction → corrected model", () => {
  applyHarnessUpTo(ORIGINAL_BASKET);
  const outlet = "0a000008-0000-0000-0000-000000000008";
  const tax = "e1000008-0000-0000-0000-000000000008";
  const dept = "d1000008-0000-0000-0000-000000000008";
  const rc = "c1000008-0000-0000-0000-000000000008";
  const product = "a2000008-0000-0000-0000-000000000008";
  const check = "fc000088-0000-0000-0000-000000000088";
  psql(
    `insert into public.tax_rates (id,hotel_id,name,rate_percent,kind,is_active) values ('${tax}','${HA}','USt 20',20,'other',true);` +
      `insert into public.departments (id,hotel_id,code,name,type,is_active) values ('${dept}','${HA}','BAR','Bar','revenue',true);` +
      `insert into public.revenue_codes (id,hotel_id,code,name,kind,department_id,tax_rate_id,is_active,posts_to_folio) values ('${rc}','${HA}','BAR','Bar','beverage','${dept}','${tax}',true,true);` +
      `insert into public.products (id,hotel_id,code,name,kind,unit_price_gross_cents,price_gross_cents,department_id,revenue_code_id,is_active) values ('${product}','${HA}','BEER','Efes','extra',600,600,'${dept}','${rc}',true);` +
      `insert into public.pos_outlets (id,hotel_id,code,name,active) values ('${outlet}','${HA}','BAR','Bar',true);` +
      `insert into public.pos_checks (id,hotel_id,outlet_id,status) values ('${check}','${HA}','${outlet}','open');`,
  );
  const overrideCall = (key: string) =>
    spawnSync(
      "psql",
      ["-v", "ON_ERROR_STOP=1", "-qAt", URL as string, "-c",
        `select set_config('request.jwt.claim.sub','${U1}',false);` +
          `select public.save_pos_basket('${HA}','${check}','[{"kind":"catalog_override","product_id":"${product}","quantity":1,"unit_price_gross_cents":999}]'::jsonb,'${key}');`],
      { encoding: "utf8" },
    );

  // BEFORE the correction: the original rejects the unknown catalog_override kind.
  const before = overrideCall("upg-before");
  assert.notEqual(before.status, 0, "the ORIGINAL save_pos_basket must reject catalog_override");
  assert.match(`${before.stdout}${before.stderr}`, /pos_line_malformed/, "original rejects it as a malformed/unknown line");
  assert.equal(psql(`select count(*) from public.pos_check_items where check_id='${check}';`).trim(), "0", "nothing inserted before the correction");
  // Capability is at v1 before the correction.
  assert.equal(psql(`select capability_version from public.application_capabilities where capability_key='pos_atomic_basket';`).trim(), "1", "capability v1 before correction");

  // Apply ONLY the forward correction.
  psqlFile(path.join(MIGRATIONS, CORRECTION));
  psql("grant all on all tables in schema public to anon, authenticated, service_role;");

  // AFTER the correction: catalog_override is accepted, retains product identity,
  // and keeps the product's tax (never a client value).
  const after = overrideCall("upg-after");
  assert.equal(after.status, 0, `corrected save_pos_basket must accept catalog_override: ${after.stdout}${after.stderr}`);
  assert.match(after.stdout, new RegExp(`"product_id"\\s*:\\s*"${product}"`), "override retains product identity");
  assert.match(after.stdout, /"unit_price_gross_cents"\s*:\s*999/, "override applies the custom price");
  assert.match(after.stdout, /"tax_rate_percent"\s*:\s*20/, "override keeps the product tax");
  assert.equal(psql(`select count(*) from public.pos_check_items where check_id='${check}' and product_id='${product}';`).trim(), "1", "exactly one override line committed after the correction");
  // Capability bumped to v2.
  assert.equal(psql(`select capability_version from public.application_capabilities where capability_key='pos_atomic_basket';`).trim(), "2", "capability v2 after correction");
});
