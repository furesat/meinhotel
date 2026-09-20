import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import path from "node:path";

const URL = process.env.PMS_TEST_DATABASE_URL;
const MIGRATIONS = path.join(process.cwd(), "supabase", "migrations");
const HARNESS = path.join(process.cwd(), "supabase", "tests", "harness");
const REGRESSION = path.join(process.cwd(), "supabase", "tests", "pos_security_integrity.sql");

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
  psqlExec("drop schema if exists public cascade; create schema public; drop schema if exists auth cascade; drop schema if exists storage cascade;");
  psqlFile(path.join(HARNESS, "bootstrap.sql"));
}
function migrationFiles(): string[] {
  return readdirSync(MIGRATIONS).filter((n) => n.endsWith(".sql")).sort();
}

const run = URL && havePsql() ? test : test.skip;

run("POS security: RLS, authoritative prices, payment ledger, lifecycle and audit", () => {
  resetSchema();
  for (const f of migrationFiles()) psqlFile(path.join(MIGRATIONS, f));
  psqlExec("grant all on all tables in schema public to anon, authenticated, service_role;");
  psqlExec("grant all on all sequences in schema public to anon, authenticated, service_role;");
  psqlFile(path.join(HARNESS, "seed.sql"));

  const res = spawnSync("psql", ["-v", "ON_ERROR_STOP=1", URL as string, "-f", REGRESSION], { encoding: "utf8" });
  const out = `${res.stdout ?? ""}${res.stderr ?? ""}`;
  assert.equal(res.status, 0, `psql exited ${res.status}:\n${out}`);
  assert.match(out, /ALL POS SECURITY INTEGRITY TESTS COMPLETED/);
  for (let i = 1; i <= 9; i += 1) {
    assert.match(out, new RegExp(`PASS PS${i}\\b`), `missing PS${i}`);
  }
});

run("POS security migrations are idempotent", () => {
  resetSchema();
  for (const f of migrationFiles()) psqlFile(path.join(MIGRATIONS, f));
  for (const f of [
    "20260905143000_pos_security_integrity.sql",
    "20260905143100_pos_security_integrity_basket_compat.sql",
    "20260905143200_pos_settlement_integrity_guard.sql",
    // Re-applied last, exactly as the ordered migration run does: it is the
    // forward correction that moves the settlement ledger insert out of the
    // caller-privileged BEFORE guard.
    "20260905160000_pos_settlement_ledger_trusted_writer.sql",
  ]) {
    psqlFile(path.join(MIGRATIONS, f));
  }
});
