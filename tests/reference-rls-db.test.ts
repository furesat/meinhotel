// Reference-definitions admin RLS — real-PostgreSQL proof.
//
// Requires `psql` on PATH and a SUPERUSER PMS_TEST_DATABASE_URL (a throwaway DB;
// its public/auth schemas are dropped). When missing the suite SKIPS — a skip is
// NOT a pass. The Node test applies bootstrap + every migration + seed, then runs
// supabase/tests/reference_definitions_rls.sql as the `authenticated` role and
// asserts every PASS RDn marker is emitted.

import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import path from "node:path";

const URL = process.env.PMS_TEST_DATABASE_URL;
const MIGRATIONS = path.join(process.cwd(), "supabase", "migrations");
const HARNESS = path.join(process.cwd(), "supabase", "tests", "harness");
const RLS_SQL = path.join(process.cwd(), "supabase", "tests", "reference_definitions_rls.sql");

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
function psqlExec(sql: string) {
  execFileSync("psql", ["-v", "ON_ERROR_STOP=1", "-q", URL as string, "-c", sql], { stdio: "pipe" });
}
function resetSchema() {
  psqlExec("drop schema if exists public cascade; create schema public; drop schema if exists auth cascade;");
  psqlFile(path.join(HARNESS, "bootstrap.sql"));
}
function migrationFiles(): string[] {
  return readdirSync(MIGRATIONS).filter((n) => n.endsWith(".sql")).sort();
}

const run = URL && havePsql() ? test : test.skip;

run("Reference definitions: owner/manager-only writes, member reads, no cross-hotel", () => {
  resetSchema();
  for (const f of migrationFiles()) psqlFile(path.join(MIGRATIONS, f));
  psqlExec("grant all on all tables in schema public to anon, authenticated, service_role;");
  psqlExec("grant all on all sequences in schema public to anon, authenticated, service_role;");
  psqlFile(path.join(HARNESS, "seed.sql"));
  const res = spawnSync("psql", ["-v", "ON_ERROR_STOP=1", URL as string, "-f", RLS_SQL], { encoding: "utf8" });
  const out = `${res.stdout ?? ""}${res.stderr ?? ""}`;
  assert.equal(res.status, 0, `psql exited ${res.status}:\n${out}`);
  assert.match(out, /ALL REFERENCE-DEFINITIONS RLS TESTS COMPLETED/);
  for (let i = 1; i <= 15; i += 1) {
    assert.match(out, new RegExp(`PASS RD${i}\\b`), `missing RD${i}`);
  }
  const currency = spawnSync("psql", ["-v", "ON_ERROR_STOP=1", URL as string, "-f", path.join(process.cwd(), "supabase", "tests", "currency_manager_authorization.sql")], { encoding: "utf8" });
  const currencyOut = `${currency.stdout ?? ""}${currency.stderr ?? ""}`;
  assert.equal(currency.status, 0, currencyOut);
  for (let i = 1; i <= 4; i++) assert.match(currencyOut, new RegExp(`PASS CURRENCY${i}\\b`));

});

run("Reference definitions RLS migration is idempotent (re-apply is a no-op)", () => {
  resetSchema();
  for (const f of migrationFiles()) psqlFile(path.join(MIGRATIONS, f));
  // Both authorization migrations must be safe to replay.
  psqlFile(path.join(MIGRATIONS, "20261214212000_currency_manager_authorization.sql"));
  psqlFile(path.join(MIGRATIONS, "20261214212000_currency_manager_authorization.sql"));
  psqlFile(path.join(MIGRATIONS, "20260725120000_reference_definitions_admin_rls.sql"));
  psqlFile(path.join(MIGRATIONS, "20260725120000_reference_definitions_admin_rls.sql"));
});
