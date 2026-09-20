// Real PostgreSQL proof for the pricing production catch-up
// (supabase/migrations/20260801130000_verify_pricing_production_deployment.sql).
//
// The production database had a migration-history mismatch: schema_migrations
// ended at 20260722130000 while reservation_pricing / reservation_night_prices
// already existed from hand-run SQL. The five pricing migrations after that mark
// were never applied, so reservation_night_prices kept the 202607230001 trigger
// that executes touch_reservation_pricing_updated_at() — a function that assigns
// NEW.updated_by, a column the night table does not have. Every posting UPDATE
// therefore aborted with 42703 and rolled back: nights stayed unposted, every
// folio_entry_id stayed null, and "Post full stay" only refreshed the page.
//
// No source-text or pure unit test can observe that, so this suite drives an
// ACTUAL PostgreSQL instance:
//
//   1. clean install → supabase/tests/pricing_posting_regression.sql (VP1..VP6b)
//   2. the REAL broken production state (migrations only up to 202607230002):
//      reproduce the 42703 posting failure, then replay the skipped migrations in
//      timestamp order and prove posting now creates folio charges
//   3. the verification migration itself: it repairs a re-broken trigger, and it
//      raises migration_prerequisite_missing when an earlier migration was skipped
//      or when a browser role can reach a trusted internal pricing RPC
//
// Requires `psql` on PATH and a SUPERUSER PMS_TEST_DATABASE_URL (a throwaway DB;
// its public/auth schemas are dropped). When missing the suite SKIPS — a skip is
// NOT a pass.

import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import path from "node:path";

const URL = process.env.PMS_TEST_DATABASE_URL;
const MIGRATIONS = path.join(process.cwd(), "supabase", "migrations");
const HARNESS = path.join(process.cwd(), "supabase", "tests", "harness");
const REGRESSION_SQL = path.join(process.cwd(), "supabase", "tests", "pricing_posting_regression.sql");

const HA = "aaaaaaaa-0000-0000-0000-00000000000a";
const U1 = "11111111-0000-0000-0000-000000000001";
const R101 = "a0111111-0000-0000-0000-000000000101";
const GA1 = "a9111111-0000-0000-0000-000000000001";

/** The last migration production actually holds the DDL for (hand-run). */
const LAST_PRODUCTION_FILE = "202607230002_reservation_pricing_completion_phase1.sql";
const VERIFY_MIGRATION = "20260801130000_verify_pricing_production_deployment.sql";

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
function psqlFileResult(file: string) {
  return spawnSync("psql", ["-v", "ON_ERROR_STOP=1", "-q", URL as string, "-f", file], { encoding: "utf8" });
}
function psql(sql: string): string {
  return execFileSync("psql", ["-v", "ON_ERROR_STOP=1", "-qAt", URL as string, "-c", sql], {
    encoding: "utf8",
  }).trim();
}
function psqlResult(sql: string) {
  return spawnSync("psql", ["-v", "ON_ERROR_STOP=1", "-qAt", URL as string, "-c", sql], { encoding: "utf8" });
}

function migrationFiles(): string[] {
  return readdirSync(MIGRATIONS).filter((n) => n.endsWith(".sql")).sort();
}

function resetSchema() {
  psql("drop schema if exists public cascade; create schema public; drop schema if exists auth cascade; drop schema if exists storage cascade;");
  psqlFile(path.join(HARNESS, "bootstrap.sql"));
}

/** Supabase grants tables/sequences by default; function privileges stay owned by the migrations. */
function applyGrantsAndSeed() {
  psql("grant all on all tables in schema public to anon, authenticated, service_role;");
  psql("grant all on all sequences in schema public to anon, authenticated, service_role;");
  psqlFile(path.join(HARNESS, "seed.sql"));
}

function applyMigrations(files: string[]) {
  for (const f of files) psqlFile(path.join(MIGRATIONS, f));
}

/** Everything up to and including `file`, in timestamp (filename) order. */
function migrationsUpTo(file: string): string[] {
  const all = migrationFiles();
  const idx = all.indexOf(file);
  assert.notEqual(idx, -1, `${file} exists in supabase/migrations`);
  return all.slice(0, idx + 1);
}
function migrationsAfter(file: string): string[] {
  const all = migrationFiles();
  return all.slice(all.indexOf(file) + 1);
}

/** Create a confirmed reservation and a confirmed nightly snapshot for it. */
function seedPricedReservation(checkIn: string, checkOut: string, cents: number): string {
  psql(`select set_config('request.jwt.claim.sub','${U1}',false);`);
  return psql(`
    select set_config('request.jwt.claim.sub','${U1}',false);
    with created as (
      select (public.create_pms_reservation(
        '${HA}','${R101}','confirmed', date '${checkIn}', date '${checkOut}', 2, 0, null, 'overnight',
        null,null,null,null,null,null,null,'${GA1}',null,null)->>'reservation_id')::uuid as id
    ), nights as (
      select c.id, coalesce(jsonb_agg(jsonb_build_object(
        'stay_date', d::date, 'source','manual_nightly','original_base_cents',${cents},
        'discount_cents',0,'tax_cents',0,'final_cents',${cents}) order by d),'[]'::jsonb) as payload
      from created c, generate_series(date '${checkIn}', date '${checkOut}' - 1, interval '1 day') d
      group by c.id
    )
    select n.id from nights n
    where public.save_reservation_pricing_snapshot('${HA}', n.id, 'manual_nightly', null, 'EUR', 'confirmed', n.payload, 'catch-up fixture') is not null;
  `).split("\n").filter(Boolean).pop() as string;
}

const run = URL && havePsql() ? test : test.skip;

run("clean install: night updates, single/full posting, idempotency and failure rollback all hold", () => {
  resetSchema();
  applyMigrations(migrationFiles());
  applyGrantsAndSeed();
  // RAISE NOTICE goes to stderr, so capture both streams.
  const res = spawnSync("psql", ["-v", "ON_ERROR_STOP=1", URL as string, "-f", REGRESSION_SQL], { encoding: "utf8" });
  const out = `${res.stdout ?? ""}${res.stderr ?? ""}`;
  assert.equal(res.status, 0, `psql exited ${res.status}:\n${out}`);
  assert.match(out, /ALL PRICING-POSTING REGRESSION DO-BLOCK TESTS COMPLETED/);
  for (const marker of ["VP1", "VP2", "VP3", "VP4", "VP4b", "VP5", "VP6", "VP6b"]) {
    assert.match(out, new RegExp(`PASS ${marker}\\b`), `missing ${marker}`);
  }
});

run("production catch-up: the real broken state fails with 42703, replaying the skipped migrations fixes posting", () => {
  // ── The production database as observed: pricing DDL present (hand-run), but
  //    every migration after 202607230002 missing.
  resetSchema();
  applyMigrations(migrationsUpTo(LAST_PRODUCTION_FILE));
  applyGrantsAndSeed();

  // The defect: the night-price trigger executes the HEADER touch function.
  assert.equal(
    psql(`select p.proname from pg_trigger t join pg_proc p on p.oid=t.tgfoid
          where t.tgrelid='public.reservation_night_prices'::regclass and not t.tgisinternal
            and t.tgname='touch_reservation_night_prices_updated_at';`),
    "touch_reservation_pricing_updated_at",
    "the broken production trigger is reproduced",
  );
  assert.equal(
    psql(`select count(*) from information_schema.columns
          where table_schema='public' and table_name='reservation_night_prices' and column_name='updated_by';`),
    "0",
    "reservation_night_prices has no updated_by column",
  );

  const reservation = seedPricedReservation("2074-01-10", "2074-01-13", 10000);
  assert.match(reservation, /^[0-9a-f-]{36}$/, `reservation was created: ${reservation}`);
  assert.equal(
    psql(`select count(*) from public.reservation_night_prices where reservation_id='${reservation}';`),
    "3",
    "the reservation has its 3 night prices (exactly like production's 15)",
  );

  // Posting fails and leaves NOTHING behind — the silent-refresh symptom.
  const broken = psqlResult(
    `select set_config('request.jwt.claim.sub','${U1}',false);
     select public.post_full_reservation_stay('${HA}','${reservation}','catch-up');`,
  );
  assert.notEqual(broken.status, 0, "posting must fail on the broken schema");
  assert.match(
    `${broken.stdout ?? ""}${broken.stderr ?? ""}`,
    /record "new" has no field "updated_by"/,
    "the failure is the production 42703",
  );
  assert.equal(
    psql(`select count(*) from public.folio_entries where reservation_id='${reservation}';`),
    "0",
    "no folio charge was created",
  );
  assert.equal(
    psql(`select count(*) from public.reservation_night_prices
          where reservation_id='${reservation}' and posting_status='unposted' and folio_entry_id is null;`),
    "3",
    "every night stayed unposted with a null folio_entry_id",
  );

  // ── The catch-up: replay the skipped files in timestamp order.
  applyMigrations(migrationsAfter(LAST_PRODUCTION_FILE));

  assert.equal(
    psql(`select p.proname from pg_trigger t join pg_proc p on p.oid=t.tgfoid
          where t.tgrelid='public.reservation_night_prices'::regclass and not t.tgisinternal
            and t.tgname='touch_reservation_night_prices_updated_at';`),
    "touch_reservation_night_prices_updated_at",
    "the catch-up repaired the trigger",
  );

  // The SAME reservation now posts: 3 charges, 30000 cents.
  const posted = psql(
    `select set_config('request.jwt.claim.sub','${U1}',false);
     select public.post_full_reservation_stay('${HA}','${reservation}','catch-up')->>'posted_amount_cents';`,
  ).split("\n").filter(Boolean).pop();
  assert.equal(posted, "30000", "the full stay posted its whole amount");
  assert.equal(
    psql(`select count(*) from public.folio_entries where reservation_id='${reservation}' and entry_type='charge';`),
    "3",
    "one folio charge per night",
  );
  assert.equal(
    psql(`select count(*) from public.reservation_night_prices
          where reservation_id='${reservation}' and posting_status='posted' and folio_entry_id is not null;`),
    "3",
    "every night is posted and linked to its charge",
  );
});

run("the verification migration repairs a re-broken trigger and is idempotent", () => {
  resetSchema();
  applyMigrations(migrationFiles());
  applyGrantsAndSeed();

  // Re-introduce exactly the production defect, as a hand-run 202607230001 would.
  psql(`drop trigger if exists touch_reservation_night_prices_updated_at on public.reservation_night_prices;
        create trigger touch_reservation_night_prices_updated_at before update on public.reservation_night_prices
          for each row execute function public.touch_reservation_pricing_updated_at();`);

  const reservation = seedPricedReservation("2074-02-10", "2074-02-12", 9000);
  const brokenAgain = psqlResult(
    `select set_config('request.jwt.claim.sub','${U1}',false);
     select public.post_full_reservation_stay('${HA}','${reservation}','re-broken');`,
  );
  assert.notEqual(brokenAgain.status, 0, "the re-broken trigger breaks posting again");

  // Applying ONLY the verification migration must repair it.
  psqlFile(path.join(MIGRATIONS, VERIFY_MIGRATION));
  assert.equal(
    psql(`select p.proname from pg_trigger t join pg_proc p on p.oid=t.tgfoid
          where t.tgrelid='public.reservation_night_prices'::regclass and not t.tgisinternal
            and t.tgname='touch_reservation_night_prices_updated_at';`),
    "touch_reservation_night_prices_updated_at",
  );
  const posted = psql(
    `select set_config('request.jwt.claim.sub','${U1}',false);
     select public.post_full_reservation_stay('${HA}','${reservation}','repaired')->>'posted_amount_cents';`,
  ).split("\n").filter(Boolean).pop();
  assert.equal(posted, "18000");

  // Idempotent: re-running it changes nothing and still succeeds.
  psqlFile(path.join(MIGRATIONS, VERIFY_MIGRATION));
  psqlFile(path.join(MIGRATIONS, VERIFY_MIGRATION));
  assert.equal(
    psql(`select count(*) from public.folio_entries where reservation_id='${reservation}' and entry_type='charge';`),
    "2",
    "re-running the verification migration posts nothing and drops nothing",
  );
});

run("the verification migration names the skipped migration instead of failing obscurely", () => {
  resetSchema();
  applyMigrations(migrationFiles());
  applyGrantsAndSeed();

  // A database that skipped 20260731120000 has no snapshot table.
  psql("drop table if exists public.reservation_pricing_snapshots cascade;");
  const res = psqlFileResult(path.join(MIGRATIONS, VERIFY_MIGRATION));
  const out = `${res.stdout ?? ""}${res.stderr ?? ""}`;
  assert.notEqual(res.status, 0, "the verification migration must refuse a half-deployed schema");
  assert.match(out, /migration_prerequisite_missing: public\.reservation_pricing_snapshots/);
  assert.match(out, /20260731120000_reservation_pricing_trusted_commit\.sql/, "it names the file to replay");
});

run("the verification migration refuses a browser-reachable trusted pricing RPC", () => {
  resetSchema();
  applyMigrations(migrationFiles());
  applyGrantsAndSeed();

  // The hole a hand-run 20260730120000 leaves behind: the trusted commit reachable
  // from the Data API. The migration must refuse the deployment, not patch it away.
  psql(`grant execute on function public.pms_commit_reservation_pricing_internal(
          uuid,uuid,uuid,integer,uuid,uuid,uuid,text,text,numeric,text,date,text,text,text,jsonb,jsonb) to authenticated;`);

  const res = psqlFileResult(path.join(MIGRATIONS, VERIFY_MIGRATION));
  const out = `${res.stdout ?? ""}${res.stderr ?? ""}`;
  assert.notEqual(res.status, 0, "a browser-reachable trusted RPC must fail the verification");
  assert.match(out, /migration_prerequisite_missing: authenticated may execute public\.pms_commit_reservation_pricing_internal/);
  assert.match(out, /20260731120000/, "it names the migration that owns the privilege matrix");

  // With the privilege matrix restored the same migration passes.
  psqlFile(path.join(MIGRATIONS, "20260731120000_reservation_pricing_trusted_commit.sql"));
  psqlFile(path.join(MIGRATIONS, VERIFY_MIGRATION));
});
