// Real integration proof for the authenticated PMS reservation transaction layer
// (migration 202607170002). Source-text and db-double unit tests cannot prove
// rollback or concurrency — this drives an ACTUAL PostgreSQL instance:
//
//   1. resets a throwaway database (drops public + auth schemas)
//   2. applies the Supabase-like bootstrap, EVERY migration, grants and a seed
//   3. runs supabase/tests/pms_reservation_transactions.sql — 16 DO-block
//      assertions covering invariants, atomic rollback and tenant rejection
//   4. fires two concurrent auto-assignments and asserts they NEVER collide
//   5. fires two concurrent check-ins and asserts exactly one card is written
//
// It requires `psql` on PATH and a SUPERUSER connection in PMS_TEST_DATABASE_URL
// (a throwaway database — its public/auth schemas are dropped). When either is
// missing the whole suite skips, so `npm test` stays green in CI without a DB.
//
// Example:
//   PMS_TEST_DATABASE_URL='postgresql://postgres@127.0.0.1:5432/pms_test' npm test

import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import path from "node:path";

type PsqlResult = { code: number | null; out: string; err: string };

// Run a psql `-c` command in its own process (its own connection/transaction) and
// capture exit code, stdout and stderr — used to drive genuinely concurrent calls.
function lastLine(text: string): string {
  const lines = text.split("\n").map((l) => l.trim()).filter((l) => l.length > 0);
  return lines[lines.length - 1] ?? "";
}

function spawnPsql(sql: string): Promise<PsqlResult> {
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

const URL = process.env.PMS_TEST_DATABASE_URL;
const MIGRATIONS = path.join(process.cwd(), "supabase", "migrations");
const HARNESS = path.join(process.cwd(), "supabase", "tests", "harness");
const TESTS_SQL = path.join(process.cwd(), "supabase", "tests", "pms_reservation_transactions.sql");
const HARDENING_SQL = path.join(process.cwd(), "supabase", "tests", "pms_history_and_policy.sql");
const ROOM_HISTORY_SQL = path.join(process.cwd(), "supabase", "tests", "pms_room_history.sql");
const PAYMENT_RECORDING_SQL = path.join(process.cwd(), "supabase", "tests", "payment_recording.sql");

const HA = "aaaaaaaa-0000-0000-0000-00000000000a";
const U1 = "11111111-0000-0000-0000-000000000001";
const GA1 = "a9111111-0000-0000-0000-000000000001";
const GA2 = "a9111111-0000-0000-0000-000000000002";
const R101 = "a0111111-0000-0000-0000-000000000101";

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
  return execFileSync("psql", ["-v", "ON_ERROR_STOP=1", "-qAt", URL as string, "-c", sql], {
    encoding: "utf8",
  });
}

function applyHarness() {
  // Fresh slate.
  psql("drop schema if exists public cascade; create schema public; drop schema if exists auth cascade;");
  psqlFile(path.join(HARNESS, "bootstrap.sql"));
  for (const f of readdirSync(MIGRATIONS).filter((n) => n.endsWith(".sql")).sort()) {
    psqlFile(path.join(MIGRATIONS, f));
  }
  // Emulate Supabase's default TABLE grants only. NEVER grant execute on all
  // functions here — that would mask the privilege matrix the migrations create.
  psql("grant all on all tables in schema public to anon, authenticated, service_role;");
  psql("grant all on all sequences in schema public to anon, authenticated, service_role;");
  psqlFile(path.join(HARNESS, "seed.sql"));
}

const run = URL && havePsql() ? test : test.skip;

run("migrations apply from a clean database and every invariant/rollback/tenant DO-block passes", () => {
  applyHarness();
  // Any failed assertion RAISEs → ON_ERROR_STOP aborts psql with a non-zero exit.
  // The per-test PASS markers are RAISE NOTICE (stderr); the final \echo is stdout.
  const res = spawnSync("psql", ["-v", "ON_ERROR_STOP=1", URL as string, "-f", TESTS_SQL], {
    encoding: "utf8",
  });
  const output = `${res.stdout ?? ""}${res.stderr ?? ""}`;
  assert.equal(res.status, 0, `psql exited ${res.status}:\n${output}`);
  assert.match(output, /ALL RPC DO-BLOCK TESTS COMPLETED/);
  // Spot-check a couple of the printed PASS markers (RAISE NOTICE → stderr).
  assert.match(output, /T7 room_stay failure → full rollback/);
  assert.match(output, /T12 remove additional guest → occupant removed, verified card preserved/);
});

run("history + policy hardening: DRAFT card sync, registration_locked, archived stays, settings-derived policy, privilege matrix", () => {
  applyHarness();
  const res = spawnSync("psql", ["-v", "ON_ERROR_STOP=1", URL as string, "-f", HARDENING_SQL], {
    encoding: "utf8",
  });
  const output = `${res.stdout ?? ""}${res.stderr ?? ""}`;
  assert.equal(res.status, 0, `psql exited ${res.status}:\n${output}`);
  assert.match(output, /ALL HISTORY\+POLICY DO-BLOCK TESTS COMPLETED/);
  assert.match(output, /H3 move dates with COMPLETED card → registration_locked/);
  assert.match(output, /H5\/H6 clear blocked by VERIFIED card → nothing deleted or changed/);
  assert.match(output, /H8 reassign after clear → new active stay, archived not reused/);
  assert.match(output, /H13 function privilege matrix matches migration/);
});

run("room-history hardening: same-date room change locked, exact archived reactivation restores occupants + cards", () => {
  applyHarness();
  const res = spawnSync("psql", ["-v", "ON_ERROR_STOP=1", URL as string, "-f", ROOM_HISTORY_SQL], {
    encoding: "utf8",
  });
  const output = `${res.stdout ?? ""}${res.stderr ?? ""}`;
  assert.equal(res.status, 0, `psql exited ${res.status}:\n${output}`);
  assert.match(output, /ALL ROOM-HISTORY DO-BLOCK TESTS COMPLETED/);
  assert.match(output, /R1 same-date room change with COMPLETED card → PT425 room_change, full rollback/);
  assert.match(output, /R3 exact reactivation → same stay\/occupants\/cards reused, no duplicates, one primary/);
  assert.match(output, /R9 different-room reassign → new active stay, archived history untouched/);
});

run("payment recording: tenant links, idempotency, role grants and fiscal state transitions", () => {
  applyHarness();
  const res = spawnSync("psql", ["-v", "ON_ERROR_STOP=1", URL as string, "-f", PAYMENT_RECORDING_SQL], {
    encoding: "utf8",
  });
  const output = `${res.stdout ?? ""}${res.stderr ?? ""}`;
  assert.equal(res.status, 0, `psql exited ${res.status}:\n${output}`);
  assert.match(output, /ALL PAYMENT RECORDING DO-BLOCK TESTS COMPLETED/);
  assert.match(output, /P1 tenant, idempotency, currency, per-hotel isolation, distinct-token rejections and initial fiscal states/);
  assert.match(output, /P2 privilege matrix, failed retry, signed terminal, idempotent replay and conflicting-result rejection/);
});

run("two concurrent create_pms_payment calls with the same key + payload yield one row and one shared id", async () => {
  applyHarness();
  const rid = "ca111111-0000-0000-0000-0000000000c1";
  psql(
    `select set_config('request.jwt.claim.sub','${U1}',false);` +
      `insert into public.reservations (id,hotel_id,primary_guest_id,status,check_in,check_out,adults,children,reservation_type) values ` +
      `('${rid}','${HA}','${GA1}','confirmed','2031-05-01','2031-05-03',1,0,'overnight');`,
  );
  const call = () =>
    spawnPsql(
      `select set_config('request.jwt.claim.sub','${U1}',false);` +
        `select public.create_pms_payment('${HA}','${rid}',null,'charge','card',4200,'ref','','concurrent-key')->>'payment_id';`,
    );
  const [a, b] = await Promise.all([call(), call()]);
  assert.equal(a.code, 0, `first call failed: ${a.err}`);
  assert.equal(b.code, 0, `second call failed: ${b.err}`);
  // The `-c` batch emits the set_config value first, then the payment id (last line).
  const idA = lastLine(a.out);
  const idB = lastLine(b.out);
  assert.ok(idA.length === 36 && idB.length === 36, `expected two payment ids, got '${idA}' / '${idB}'`);
  assert.equal(idA, idB, "both concurrent callers must receive the same payment id");
  const rows = psql(`select count(*) from public.payments where hotel_id='${HA}' and idempotency_key='concurrent-key';`).trim();
  assert.equal(rows, "1", "exactly one payment row for the shared idempotency key");
});

run("two concurrent create_pms_payment calls with the same key but a different amount reject one as PT431", async () => {
  applyHarness();
  const rid = "ca111111-0000-0000-0000-0000000000c2";
  psql(
    `select set_config('request.jwt.claim.sub','${U1}',false);` +
      `insert into public.reservations (id,hotel_id,primary_guest_id,status,check_in,check_out,adults,children,reservation_type) values ` +
      `('${rid}','${HA}','${GA1}','confirmed','2031-06-01','2031-06-03',1,0,'overnight');`,
  );
  const call = (amount: number) =>
    spawnPsql(
      `select set_config('request.jwt.claim.sub','${U1}',false);` +
        `select public.create_pms_payment('${HA}','${rid}',null,'charge','card',${amount},'ref','','conflict-key')->>'payment_id';`,
    );
  const [a, b] = await Promise.all([call(5000), call(6000)]);
  const results = [a, b];
  const ok = results.filter((r) => r.code === 0);
  const failed = results.filter((r) => r.code !== 0);
  assert.equal(ok.length, 1, `exactly one call should succeed (got ${ok.length})`);
  assert.equal(failed.length, 1, `exactly one call should fail (got ${failed.length})`);
  assert.match(failed[0].err, /PT431|payment_idempotency_conflict/, `loser must be a fingerprint conflict: ${failed[0].err}`);
  const rows = psql(`select count(*) from public.payments where hotel_id='${HA}' and idempotency_key='conflict-key';`).trim();
  assert.equal(rows, "1", "a conflicting key must never create a second row");
});

run("two concurrent auto-assignments never receive the same room", () => {
  applyHarness();
  psql(
    `select set_config('request.jwt.claim.sub','${U1}',false);` +
      `update public.rooms set housekeeping_status='clean' where hotel_id='${HA}' and number in ('101','102');` +
      `delete from public.reservations where hotel_id='${HA}';` +
      `insert into public.reservations (id,hotel_id,primary_guest_id,status,check_in,check_out,adults,children,reservation_type) values ` +
      `('c1111111-0000-0000-0000-000000000001','${HA}','${GA1}','confirmed','2028-01-10','2028-01-12',1,0,'overnight'),` +
      `('c1111111-0000-0000-0000-000000000002','${HA}','${GA2}','confirmed','2028-01-10','2028-01-12',1,0,'overnight');`,
  );
  const auto = (rid: string) =>
    new Promise<void>((resolve, reject) => {
      const p = spawn("psql", [
        "-v",
        "ON_ERROR_STOP=1",
        "-qAt",
        URL as string,
        "-c",
        `select set_config('request.jwt.claim.sub','${U1}',false);` +
          `select public.set_pms_reservation_placement('${HA}','${rid}',null,null,null,true)->>'room_id';`,
      ]);
      p.on("exit", (code: number) => (code === 0 ? resolve() : reject(new Error("auto-assign failed"))));
      p.on("error", reject);
    });
  return Promise.all([
    auto("c1111111-0000-0000-0000-000000000001"),
    auto("c1111111-0000-0000-0000-000000000002"),
  ]).then(() => {
    const distinct = psql(
      `select count(distinct room_id) || '/' || count(*) from public.reservations where hotel_id='${HA}' and room_id is not null;`,
    ).trim();
    assert.equal(distinct, "2/2", "both auto-assignments must land on distinct rooms");
    const doubled = psql(
      `select count(*) from public.room_stays a join public.room_stays b on a.room_id=b.room_id and a.id<>b.id ` +
        `and daterange(a.check_in,a.check_out,'[)') && daterange(b.check_in,b.check_out,'[)') ` +
        `and a.status in ('reserved','in_house') and b.status in ('reserved','in_house');`,
    ).trim();
    assert.equal(doubled, "0", "no room may hold two overlapping active stays");
  });
});

run("two concurrent check-ins resolve to exactly one checked_in with one card", () => {
  applyHarness();
  psql(
    `select set_config('request.jwt.claim.sub','${U1}',false);` +
      `update public.rooms set housekeeping_status='clean' where id='${R101}';` +
      `select public.create_pms_reservation('${HA}','${R101}','confirmed','2028-03-10','2028-03-12',1,0,null,'overnight',` +
      `null,null,null,null,null,null,null,'${GA1}',null,null);`,
  );
  const rid = psql(`select id from public.reservations where hotel_id='${HA}' limit 1;`).trim();
  const checkin = () =>
    new Promise<void>((resolve) => {
      const p = spawn("psql", [
        "-qAt",
        URL as string,
        "-c",
        `select set_config('request.jwt.claim.sub','${U1}',false);` +
          `select public.transition_pms_reservation('${HA}','${rid}','checked_in',null,null)->>'status';`,
      ]);
      p.on("exit", () => resolve()); // one of the two is expected to fail (invalid_transition)
      p.on("error", () => resolve());
    });
  return Promise.all([checkin(), checkin()]).then(() => {
    assert.equal(psql(`select status from public.reservations where id='${rid}';`).trim(), "checked_in");
    assert.equal(
      psql(`select count(*) from public.guest_cards where reservation_id='${rid}';`).trim(),
      "1",
      "exactly one guest card despite two concurrent check-ins",
    );
  });
});
