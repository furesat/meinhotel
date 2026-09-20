// Real integration proof for the Quick Posting (/pos) flow. Source-text and
// pure-unit tests (tests/quick-posting.test.ts) cannot prove RLS, RPC role
// gating or registry idempotency — this drives an ACTUAL PostgreSQL instance:
//
//   1. resets a throwaway database (drops public + auth schemas)
//   2. applies the Supabase-like bootstrap, EVERY migration, grants and the seed
//   3. runs supabase/tests/quick_posting.sql — 17 DO-block assertions (QP1..QP17)
//
// It requires `psql` on PATH and a SUPERUSER connection in PMS_TEST_DATABASE_URL
// (a throwaway database — its public/auth schemas are dropped). When either is
// missing the whole suite SKIPS, so `npm test` stays green in CI without a DB.
// A skip is NOT a pass — see the PR report for how these are counted.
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
const QUICK_POSTING_SQL = path.join(process.cwd(), "supabase", "tests", "quick_posting.sql");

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
  psql("drop schema if exists public cascade; create schema public; drop schema if exists auth cascade; drop schema if exists storage cascade;");
  psqlFile(path.join(HARNESS, "bootstrap.sql"));
  for (const f of readdirSync(MIGRATIONS).filter((n) => n.endsWith(".sql")).sort()) {
    psqlFile(path.join(MIGRATIONS, f));
  }
  psql("grant all on all tables in schema public to anon, authenticated, service_role;");
  psql("grant all on all sequences in schema public to anon, authenticated, service_role;");
  psqlFile(path.join(HARNESS, "seed.sql"));
}

const run = URL && havePsql() ? test : test.skip;

run("Quick Posting: eligibility, role gating, revenue-code checks, RLS and registry idempotency", () => {
  applyHarness();
  const res = spawnSync("psql", ["-v", "ON_ERROR_STOP=1", URL as string, "-f", QUICK_POSTING_SQL], { encoding: "utf8" });
  const output = `${res.stdout ?? ""}${res.stderr ?? ""}`;
  assert.equal(res.status, 0, `psql exited ${res.status}:\n${output}`);
  assert.match(output, /ALL QUICK-POSTING DO-BLOCK TESTS COMPLETED/);
  // Spot-check the money-critical markers (RAISE NOTICE → stderr).
  assert.match(output, /PASS QP1 checked-in product posting/);
  assert.match(output, /PASS QP3 locked folio rejected/);
  assert.match(output, /PASS QP10 staff cannot manual post/);
  assert.match(output, /PASS QP12 same key \+ same payload → one entry, replays id/);
  assert.match(output, /PASS QP13 same key \+ changed payload → conflict/);
  assert.match(output, /PASS QP16 staff cannot write POS definitions/);
  assert.match(output, /PASS QP17 owner\/manager can write POS definitions/);
});
