// Real integration proof for the commercial pricing core. Source-text and pure
// unit tests cannot prove same-hotel composite FK enforcement, role-aware RLS,
// tenant isolation, trusted append-only audit, or a real upgrade backfill —
// this drives an ACTUAL PostgreSQL instance.
//
//   Suite 1 (clean install): reset DB, apply bootstrap + EVERY migration +
//   grants + seed, run supabase/tests/commercial_pricing.sql (CP1..CP11).
//
//   Suite 2 (real upgrade path): reset DB, apply bootstrap + every migration
//   BEFORE 20260724120000, seed an agency with THREE legacy agency-linked rate
//   plans (and a second agency with exactly one), THEN apply 20260724120000 and
//   assert the backfill created every link, granted at most one active default,
//   recorded a conflict for the multi-plan agency, and is idempotent on re-apply.
//   This is a genuine upgrade — fixtures exist BEFORE the migration runs; its
//   own SQL performs the backfill (not copied into the test).
//
// Requires `psql` on PATH and a SUPERUSER PMS_TEST_DATABASE_URL (a throwaway DB;
// its public/auth schemas are dropped). When missing the suite SKIPS — a skip
// is NOT a pass. (Both suites WERE run against a real PostgreSQL 16 during
// development; all assertions passed.)

import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import path from "node:path";

const URL = process.env.PMS_TEST_DATABASE_URL;
const MIGRATIONS = path.join(process.cwd(), "supabase", "migrations");
const HARNESS = path.join(process.cwd(), "supabase", "tests", "harness");
const COMMERCIAL_SQL = path.join(process.cwd(), "supabase", "tests", "commercial_pricing.sql");
const COMMERCIAL_MIGRATION = "20260724120000_commercial_pricing_core.sql";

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
function psqlQuery(sql: string): string {
  return execFileSync("psql", ["-v", "ON_ERROR_STOP=1", "-qAt", URL as string, "-c", sql], { encoding: "utf8" }).trim();
}
function resetSchema() {
  psqlExec("drop schema if exists public cascade; create schema public; drop schema if exists auth cascade;");
  psqlFile(path.join(HARNESS, "bootstrap.sql"));
}
function migrationFiles(): string[] {
  return readdirSync(MIGRATIONS).filter((n) => n.endsWith(".sql")).sort();
}

const run = URL && havePsql() ? test : test.skip;

run("Commercial pricing (clean install): FKs, RLS, tenant isolation, audit, scope, existing-table hardening", () => {
  resetSchema();
  for (const f of migrationFiles()) psqlFile(path.join(MIGRATIONS, f));
  psqlExec("grant all on all tables in schema public to anon, authenticated, service_role;");
  psqlExec("grant all on all sequences in schema public to anon, authenticated, service_role;");
  psqlFile(path.join(HARNESS, "seed.sql"));
  // RAISE NOTICE goes to stderr, so capture both streams.
  const res = spawnSync("psql", ["-v", "ON_ERROR_STOP=1", URL as string, "-f", COMMERCIAL_SQL], { encoding: "utf8" });
  const out = `${res.stdout ?? ""}${res.stderr ?? ""}`;
  assert.equal(res.status, 0, `psql exited ${res.status}:\n${out}`);
  assert.match(out, /ALL COMMERCIAL-PRICING DO-BLOCK TESTS COMPLETED/);
  for (const cp of ["CP1", "CP2", "CP3", "CP4", "CP5", "CP6", "CP7", "CP8", "CP9", "CP10", "CP11", "CP12", "CP13", "CP14", "CP15", "CP16", "CP17"]) {
    assert.match(out, new RegExp(`PASS ${cp}\\b`), `missing ${cp}`);
  }
});

run("Commercial pricing (real upgrade): multi-plan legacy agency backfill is safe + idempotent", () => {
  resetSchema();
  // Apply every migration BEFORE the commercial one (a genuine pre-upgrade DB).
  for (const f of migrationFiles()) {
    if (f >= COMMERCIAL_MIGRATION) break;
    psqlFile(path.join(MIGRATIONS, f));
  }
  // Seed a pre-upgrade hotel: agency M with THREE legacy plans, agency S with one.
  const H = "eeeeeeee-0000-0000-0000-0000000000ee";
  const AM = "e6000000-0000-0000-0000-0000000000a1"; // multi-plan agency
  const AS = "e6000000-0000-0000-0000-0000000000a2"; // single-plan agency
  psqlExec(`insert into public.hotels (id, name, timezone, currency, settings) values ('${H}','Upgrade Hotel','Europe/Istanbul','EUR','{}'::jsonb);`);
  psqlExec(`insert into public.agencies (id, hotel_id, code, name, type) values
    ('${AM}','${H}','MULTI','Multi Agency','agency'),
    ('${AS}','${H}','SINGLE','Single Agency','agency');`);
  psqlExec(`insert into public.rate_plans (id, hotel_id, name, code, agency_id) values
    ('e7000000-0000-0000-0000-0000000000f1','${H}','M1','M1','${AM}'),
    ('e7000000-0000-0000-0000-0000000000f2','${H}','M2','M2','${AM}'),
    ('e7000000-0000-0000-0000-0000000000f3','${H}','M3','M3','${AM}'),
    ('e7000000-0000-0000-0000-0000000000f4','${H}','S1','S1','${AS}');`);

  // NOW apply the commercial migration — its own backfill runs against real
  // pre-existing rows.
  psqlFile(path.join(MIGRATIONS, COMMERCIAL_MIGRATION));

  const links = () => Number(psqlQuery(`select count(*) from public.rate_plan_agencies where agency_id='${AM}';`));
  const defaults = () => Number(psqlQuery(`select count(*) from public.rate_plan_agencies where agency_id='${AM}' and is_default and active;`));
  const singleDefault = () => Number(psqlQuery(`select count(*) from public.rate_plan_agencies where agency_id='${AS}' and is_default and active;`));
  const conflicts = () => Number(psqlQuery(`select count(*) from public.commercial_pricing_audit where entity_id='${AM}' and action='backfill_default_conflict';`));

  assert.equal(links(), 3, "all three legacy links backfilled");
  assert.equal(defaults(), 0, "multi-plan agency gets NO arbitrary default");
  assert.equal(singleDefault(), 1, "single-plan agency gets exactly one default");
  assert.equal(conflicts(), 1, "a default conflict is recorded for the owner");

  // Re-apply: idempotent — no new links, no new defaults, no duplicate conflict.
  psqlFile(path.join(MIGRATIONS, COMMERCIAL_MIGRATION));
  assert.equal(links(), 3, "re-apply does not duplicate links");
  assert.equal(defaults(), 0, "re-apply does not create a default");
  assert.equal(singleDefault(), 1, "re-apply keeps the single default");
  assert.equal(conflicts(), 1, "re-apply does not duplicate the conflict");
});
