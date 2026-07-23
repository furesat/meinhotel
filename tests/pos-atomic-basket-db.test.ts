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
function applyHarness() {
  psql("drop schema if exists public cascade; create schema public; drop schema if exists auth cascade;");
  psqlFile(path.join(HARNESS, "bootstrap.sql"));
  for (const f of readdirSync(MIGRATIONS).filter((n) => n.endsWith(".sql")).sort()) psqlFile(path.join(MIGRATIONS, f));
  psql("grant all on all tables in schema public to anon, authenticated, service_role;");
  psql("grant all on all sequences in schema public to anon, authenticated, service_role;");
  psqlFile(path.join(HARNESS, "seed.sql"));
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
