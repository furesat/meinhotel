// Real integration proof for the commercial pricing core. Source-text and pure
// unit tests cannot prove same-hotel composite FK enforcement, role-aware RLS,
// tenant isolation, backfill idempotency or append-only audit immutability —
// this drives an ACTUAL PostgreSQL instance:
//
//   1. resets a throwaway database (drops public + auth schemas)
//   2. applies the Supabase-like bootstrap, EVERY migration, grants and the seed
//   3. runs supabase/tests/commercial_pricing.sql — CP1..CP9 DO-block assertions
//
// It requires `psql` on PATH and a SUPERUSER connection in PMS_TEST_DATABASE_URL
// (a throwaway database — its public/auth schemas are dropped). When either is
// missing the whole suite SKIPS, so `npm test` stays green in CI without a DB.
// A skip is NOT a pass — see the PR report (this suite WAS run against a real
// PostgreSQL 16 during development and all CP1..CP9 assertions passed).
//
// Example:
//   PMS_TEST_DATABASE_URL='postgresql://postgres@127.0.0.1:5432/pms_test' npm test

import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import path from "node:path";

const URL = process.env.PMS_TEST_DATABASE_URL;
const MIGRATIONS = path.join(process.cwd(), "supabase", "migrations");
const HARNESS = path.join(process.cwd(), "supabase", "tests", "harness");
const COMMERCIAL_SQL = path.join(process.cwd(), "supabase", "tests", "commercial_pricing.sql");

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

function applyHarness() {
  psql("drop schema if exists public cascade; create schema public; drop schema if exists auth cascade;");
  psqlFile(path.join(HARNESS, "bootstrap.sql"));
  for (const f of readdirSync(MIGRATIONS).filter((n) => n.endsWith(".sql")).sort()) {
    psqlFile(path.join(MIGRATIONS, f));
  }
  psql("grant all on all tables in schema public to anon, authenticated, service_role;");
  psql("grant all on all sequences in schema public to anon, authenticated, service_role;");
  psqlFile(path.join(HARNESS, "seed.sql"));
}

const run = URL && havePsql() ? test : test.skip;

run("Commercial pricing: install, composite FKs, role-aware RLS, tenant isolation, backfill, audit", () => {
  applyHarness();
  const res = spawnSync("psql", ["-v", "ON_ERROR_STOP=1", URL as string, "-f", COMMERCIAL_SQL], { encoding: "utf8" });
  const output = `${res.stdout ?? ""}${res.stderr ?? ""}`;
  assert.equal(res.status, 0, `psql exited ${res.status}:\n${output}`);
  assert.match(output, /ALL COMMERCIAL-PRICING DO-BLOCK TESTS COMPLETED/);
  assert.match(output, /PASS CP1 clean install/);
  assert.match(output, /PASS CP2 legacy agency_id backfill/);
  assert.match(output, /PASS CP3 cross-tenant contract rejected/);
  assert.match(output, /PASS CP4 role-aware contract RLS/);
  assert.match(output, /PASS CP5 tenant isolation/);
  assert.match(output, /PASS CP6 one-default-per-agency/);
  assert.match(output, /PASS CP7 contract check constraints/);
  assert.match(output, /PASS CP8 append-only audit immutability/);
  assert.match(output, /PASS CP9 period cents non-negativity/);
});
