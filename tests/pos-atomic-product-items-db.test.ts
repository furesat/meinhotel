// Real integration proof for the atomic Bar POS product-item RPC
// (add_pos_product_items, migration 20260722130000). Source/unit tests cannot
// prove atomic rollback, RPC role gating, registry idempotency or concurrency —
// this drives an ACTUAL PostgreSQL instance:
//
//   1. resets a throwaway database (drops public + auth schemas)
//   2. applies the Supabase-like bootstrap, EVERY migration, grants and the seed
//   3. runs supabase/tests/pos_atomic_product_items.sql — DO-blocks QP-ATOMIC 1..21
//   4. fires two concurrent identical calls and asserts ONE item set (scenario 19)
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
const ATOMIC_SQL = path.join(process.cwd(), "supabase", "tests", "pos_atomic_product_items.sql");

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
  psql("drop schema if exists public cascade; create schema public; drop schema if exists auth cascade; drop schema if exists storage cascade;");
  psqlFile(path.join(HARNESS, "bootstrap.sql"));
  for (const f of readdirSync(MIGRATIONS).filter((n) => n.endsWith(".sql")).sort()) psqlFile(path.join(MIGRATIONS, f));
  psql("grant all on all tables in schema public to anon, authenticated, service_role;");
  psql("grant all on all sequences in schema public to anon, authenticated, service_role;");
  psqlFile(path.join(HARNESS, "seed.sql"));
}

const run = URL && havePsql() ? test : test.skip;

run("add_pos_product_items DO-block suite (QP-ATOMIC 1..21)", () => {
  applyHarness();
  const res = spawnSync("psql", ["-v", "ON_ERROR_STOP=1", URL as string, "-f", ATOMIC_SQL], { encoding: "utf8" });
  const output = `${res.stdout ?? ""}${res.stderr ?? ""}`;
  assert.equal(res.status, 0, `psql exited ${res.status}:\n${output}`);
  assert.match(output, /ALL POS-ATOMIC DO-BLOCK TESTS COMPLETED/);
  assert.match(output, /PASS QP-ATOMIC1\/3\/4 atomic add, server-authoritative price\+tax/);
  assert.match(output, /PASS QP-ATOMIC2 rollback on invalid second line/);
  assert.match(output, /PASS QP-ATOMIC17 same key \+ same payload/);
  assert.match(output, /PASS QP-ATOMIC18 same key \+ changed payload → conflict/);
  assert.match(output, /PASS QP-ATOMIC20 housekeeping rejected, staff allowed/);
  assert.match(output, /PASS QP-ATOMIC21 registry completes only after success/);
  // Corrective follow-up scenarios.
  assert.match(output, /PASS ATOMIC-C1\.\.C6 accounting \+ outlet hotel-scoping/);
  assert.match(output, /PASS ATOMIC-R1 replay independent of settled check/);
  assert.match(output, /PASS ATOMIC-R2 replay independent of product price/);
  assert.match(output, /PASS ATOMIC-T1 batch vs full-check totals contract/);
});

run("QP-ATOMIC19: two concurrent identical requests create ONE item set", async () => {
  applyHarness();
  const outlet = "cc000001-0000-0000-0000-0000000000c1";
  const product = "cc000002-0000-0000-0000-0000000000c2";
  const check = "cc000003-0000-0000-0000-0000000000c3";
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
        `select public.add_pos_product_items('${HA}','${check}','[{"product_id":"${product}","quantity":1}]'::jsonb,'conc-key');`,
    );
  const [a, b] = await Promise.all([call(), call()]);
  assert.equal(a.code, 0, `first concurrent call failed: ${a.err}`);
  assert.equal(b.code, 0, `second concurrent call failed: ${b.err}`);
  const items = psql(`select count(*) from public.pos_check_items where check_id='${check}';`).trim();
  assert.equal(items, "1", "exactly one item inserted for two concurrent identical requests");
  const reg = psql(`select count(*) from public.financial_txn_idempotency where operation_type='pos_add_product_items' and idempotency_key='conc-key';`).trim();
  assert.equal(reg, "1", "exactly one registry row for the shared key");
});
