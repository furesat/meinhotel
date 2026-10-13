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
import { rolesWithPermission, type HotelPermission } from "../lib/auth/permissions";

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
const INVOICE_FOLIO_SQL = path.join(process.cwd(), "supabase", "tests", "invoice_folio.sql");
const INVOICE_FOLIO_EXTRAS_SQL = path.join(process.cwd(), "supabase", "tests", "invoice_folio_extras.sql");
const RKSV_READY_SQL = path.join(process.cwd(), "supabase", "tests", "rksv_ready.sql");
const VACATION_RENTALS_SQL = path.join(process.cwd(), "supabase", "tests", "vacation_rentals.sql");
const VR_OPERATIONS_SQL = path.join(process.cwd(), "supabase", "tests", "vr_operations.sql");
const CHECKIN_ROOM_OCCUPIED_SQL = path.join(process.cwd(), "supabase", "tests", "checkin_room_occupied.sql");
const ROLE_AUTHZ_SQL = path.join(process.cwd(), "supabase", "tests", "front_office_role_authorization.sql");
const AUTHZ_HARDENING_SQL = path.join(process.cwd(), "supabase", "tests", "front_office_authz_hardening.sql");
const OCCUPANT_CONTEXT_SQL = path.join(process.cwd(), "supabase", "tests", "reservation_occupant_context.sql");
const OCCUPANT_HARDENING_SQL = path.join(process.cwd(), "supabase", "tests", "reservation_occupant_hardening.sql");
const OCCUPANT_EDITING_SQL = path.join(process.cwd(), "supabase", "tests", "reservation_occupant_editing.sql");
const COMMERCIAL_PRICING_SQL = path.join(process.cwd(), "supabase", "tests", "reservation_commercial_pricing.sql");
const TRUSTED_PRICING_SQL = path.join(process.cwd(), "supabase", "tests", "reservation_pricing_trusted_commit.sql");
const OCCUPANT_HARDENING_MIGRATION = "20260725140000_reservation_occupant_context_hardening.sql";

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

run("occupant context: role/kind/order/age + stay-context nationality/contact persisted, mirrored, reloadable, atomic", () => {
  applyHarness();
  const res = spawnSync("psql", ["-v", "ON_ERROR_STOP=1", URL as string, "-f", OCCUPANT_CONTEXT_SQL], {
    encoding: "utf8",
  });
  const output = `${res.stdout ?? ""}${res.stderr ?? ""}`;
  assert.equal(res.status, 0, `psql exited ${res.status}:\n${output}`);
  assert.match(output, /ALL OCCUPANT-CONTEXT DO-BLOCK TESTS COMPLETED/);
  assert.match(output, /O1 occupant context persisted \+ mirrored onto stay_guests/);
  assert.match(output, /O2 stay-context nationality did not touch the guest profile/);
  assert.match(output, /O4 primary stay contact stored as reservation context, profile intact/);
  assert.match(output, /O5 injected failure rolled the WHOLE aggregate back/);
  assert.match(output, /O6 unknown child age never fabricated/);
});

run("occupant hardening: unnamed slot persistence/reload, DB fail-closed validation, primary-as-additional, atomic rollback", () => {
  applyHarness();
  const res = spawnSync("psql", ["-v", "ON_ERROR_STOP=1", URL as string, "-f", OCCUPANT_HARDENING_SQL], {
    encoding: "utf8",
  });
  const output = `${res.stdout ?? ""}${res.stderr ?? ""}`;
  assert.equal(res.status, 0, `psql exited ${res.status}:\n${output}`);
  assert.match(output, /ALL OCCUPANT-HARDENING DO-BLOCK TESTS COMPLETED/);
  assert.match(output, /H1 unnamed adult \+ child slots persist/);
  assert.match(output, /H3 DB fails closed on structured/);
  assert.match(output, /H4 primary-as-additional rejected inside the RPC/);
  assert.match(output, /H5 mid-loop failure rolls the whole aggregate back/);
  assert.match(output, /H6 mixed payload \+ malformed uuid\/ordinal\/age\/date all return controlled PT430/);
  // The corrective migration re-runs idempotently.
  psqlFile(path.join(MIGRATIONS, OCCUPANT_HARDENING_MIGRATION));
});

run("occupant editing: atomic slot replacement/unnamed-add, locked-card protection, rollback, duplicate/primary-as-additional", () => {
  applyHarness();
  const res = spawnSync("psql", ["-v", "ON_ERROR_STOP=1", URL as string, "-f", OCCUPANT_EDITING_SQL], {
    encoding: "utf8",
  });
  const output = `${res.stdout ?? ""}${res.stderr ?? ""}`;
  assert.equal(res.status, 0, `psql exited ${res.status}:\n${output}`);
  assert.match(output, /ALL OCCUPANT-EDITING DO-BLOCK TESTS COMPLETED/);
  assert.match(output, /E1 atomic edit: exact slot replacement/);
  assert.match(output, /E2 locked-card protection: VERIFIED occupant removal rejected/);
  assert.match(output, /E3 atomic rollback: a mid-update failure left the reservation/);
  assert.match(output, /E4 update rejects primary-as-additional \(PT409\) and duplicate guest/);
  assert.match(output, /E5 optimistic concurrency: a stale expected_updated_at is rejected \(PT427\)/);
  assert.match(output, /E6 locked occupant cannot be moved \/ reclassified \/ re-nationalized \(PT426\)/);
  assert.match(output, /E7 an occupant edit preserves unrelated fields \(notes \/ board\) from the locked row/);
});

run("commercial pricing: trusted recompute, immutable snapshot, atomic rollback, optimistic concurrency, zero-price approval", () => {
  applyHarness();
  const res = spawnSync("psql", ["-v", "ON_ERROR_STOP=1", URL as string, "-f", COMMERCIAL_PRICING_SQL], {
    encoding: "utf8",
  });
  const output = `${res.stdout ?? ""}${res.stderr ?? ""}`;
  assert.equal(res.status, 0, `psql exited ${res.status}:\n${output}`);
  assert.match(output, /ALL COMMERCIAL-PRICING DO-BLOCK TESTS COMPLETED/);
  assert.match(output, /C1 trusted recompute: total summed from nights/);
  assert.match(output, /C2 atomic rollback: an invalid night fails closed \(PT422\)/);
  assert.match(output, /C4 zero-price approval: a zero total is blocked \(PT429\)/);
});

run("trusted pricing commit: exact night dates, tenant-safe refs, DB child ages, posted-night lock, append-only snapshots, atomic create", () => {
  applyHarness();
  const res = spawnSync("psql", ["-v", "ON_ERROR_STOP=1", URL as string, "-f", TRUSTED_PRICING_SQL], {
    encoding: "utf8",
  });
  const output = `${res.stdout ?? ""}${res.stderr ?? ""}`;
  assert.equal(res.status, 0, `psql exited ${res.status}:\n${output}`);
  assert.match(output, /ALL TRUSTED-PRICING DO-BLOCK TESTS COMPLETED/);
  assert.match(output, /P1 night dates must cover the stay exactly/);
  assert.match(output, /P2 cross-tenant commercial references rejected \(PT403\)/);
  assert.match(output, /P3 child ages are re-derived from reservation_occupants/);
  assert.match(output, /P4 posted nights block repricing \(PT432\)/);
  assert.match(output, /P5 snapshots are append-only \+ versioned/);
  assert.match(output, /P6 create \+ occupant context \+ pricing are ONE transaction/);
  assert.match(output, /P7 snapshots are append-only in the database/);
  assert.match(output, /P8 priced create \+ then_check_in reaches checked_in/);
});

run("pricing commit is trusted-path only: browsers cannot execute it and the old browser-callable save is gone", async () => {
  applyHarness();
  // The withdrawn browser-callable function must no longer exist at all.
  assert.equal(
    psql("select count(*) from pg_proc where proname='save_reservation_commercial_pricing';").trim(),
    "0",
    "the browser-callable pricing save must be dropped",
  );
  // The internal commit exists but is NOT executable by anon/authenticated.
  for (const fn of ["pms_commit_reservation_pricing_internal", "pms_create_reservation_with_pricing_internal"]) {
    assert.equal(psql(`select count(*) from pg_proc where proname='${fn}';`).trim(), "1", `${fn} exists`);
    for (const role of ["anon", "authenticated"]) {
      assert.equal(
        psql(
          `select coalesce(bool_or(has_function_privilege('${role}', p.oid, 'EXECUTE')), false) from pg_proc p where p.proname='${fn}';`,
        ).trim(),
        "f",
        `${role} must NOT be able to execute ${fn}`,
      );
    }
    assert.equal(
      psql(
        `select coalesce(bool_or(has_function_privilege('service_role', p.oid, 'EXECUTE')), false) from pg_proc p where p.proname='${fn}';`,
      ).trim(),
      "t",
      `the trusted server path (service_role) must be able to execute ${fn}`,
    );
  }
  // A real authenticated session submitting fabricated nights is refused.
  const rid = lastLine(psql(
    `select set_config('request.jwt.claim.sub','${U1}',false);` +
      `select public.create_pms_reservation('${HA}','${R101}','confirmed','2073-01-10','2073-01-12',2,0,null,'overnight',` +
      `null,null,null,null,null,null,null,'${GA1}',null,null)->>'reservation_id';`,
  ));
  const forged = await asUserExpectFail(
    U1,
    `select public.pms_commit_reservation_pricing_internal('${U1}','${HA}','${rid}',0,null,null,null,'EUR','EUR',1,'booking_date','2073-01-01','x','draft',null,'{}'::jsonb,` +
      `jsonb_build_array(jsonb_build_object('stay_date','2073-01-10','original_base_cents',1,'discount_cents',0,'tax_cents',0,'final_cents',1,'source','rate_engine'),` +
      `jsonb_build_object('stay_date','2073-01-11','original_base_cents',1,'discount_cents',0,'tax_cents',0,'final_cents',1,'source','rate_engine')))`,
  );
  assert.notEqual(forged.code, 0, "an authenticated client must not be able to commit fabricated pricing");
  assert.match(forged.err, /permission denied|does not exist/i, `expected a privilege denial: ${forged.err}`);
  assert.equal(
    psql(`select count(*) from public.reservation_pricing where reservation_id='${rid}';`).trim(),
    "0",
    "the forged pricing must not have been written",
  );
});

run("occupant lockdown: direct reservation_occupants DML is denied for EVERY role; the authorized RPC still writes", () => {
  applyHarness();
  seedRoleMembers();
  // Create a reservation (with occupant context) through the authorized RPC as owner.
  const rid = lastLine(psql(
    `select set_config('request.jwt.claim.sub','${U1}',false);` +
      `select public.create_pms_reservation('${HA}','${R101}','confirmed','2051-01-10','2051-01-12',2,0,null,'overnight',` +
      `null,null,null,null,null,null,null,'${GA1}',null,` +
      `'[{"guest_id":"${GA2}","slot_key":"adult-1","kind":"adult","ordinal":1}]'::jsonb)->>'reservation_id';`,
  ));
  assert.equal(rid.length, 36, "authorized RPC created the reservation");
  assert.equal(
    psql(`select count(*) from public.reservation_occupants where reservation_id='${rid}';`).trim(),
    "2",
    "the RPC wrote the primary + accompanying occupant rows",
  );

  // Direct Data-API writes are denied for EVERY role (RLS has no write policy).
  for (const uid of [U1, U_MANAGER, U_FRONT, U_ACCT, U_STAFF, U_HOUSE]) {
    // INSERT is rejected outright.
    const ins = spawnSync("psql", ["-v", "ON_ERROR_STOP=1", URL as string, "-c",
      `begin; select set_config('request.jwt.claim.sub','${uid}',true); set local role authenticated;` +
        `insert into public.reservation_occupants(hotel_id,reservation_id,guest_id,role,kind,ordinal,slot_key)` +
        ` values ('${HA}','${rid}','${GA1}','accompanying','adult',9,'adult-9'); commit;`,
    ], { encoding: "utf8" });
    assert.notEqual(ins.status, 0, `direct INSERT must be denied for ${uid}`);
    assert.match(`${ins.stderr ?? ""}`, /row-level security|violates/i, `RLS denial for ${uid}: ${ins.stderr}`);
    // UPDATE / DELETE are RLS-filtered to zero rows (the occupant survives).
    asUser(uid, `update public.reservation_occupants set nationality='HACK' where reservation_id='${rid}'`);
    asUser(uid, `delete from public.reservation_occupants where reservation_id='${rid}'`);
  }
  assert.equal(
    psql(`select count(*) from public.reservation_occupants where reservation_id='${rid}';`).trim(),
    "2",
    "no direct UPDATE/DELETE changed or removed occupant rows",
  );
  assert.equal(
    psql(`select count(*) from public.reservation_occupants where reservation_id='${rid}' and nationality='HACK';`).trim(),
    "0",
    "no direct UPDATE mutated occupant context",
  );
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
      `select public.create_pms_reservation('${HA}','${R101}','confirmed','2000-03-10','2000-03-12',1,0,null,'overnight',` +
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

// ── Invoice & Folio transaction layer (migration 202607170007) ───────────────

run("invoice/folio: issuance, snapshots, totals, credit notes, balances, checkout gate, privilege matrix", () => {
  applyHarness();
  const res = spawnSync("psql", ["-v", "ON_ERROR_STOP=1", URL as string, "-f", INVOICE_FOLIO_SQL], { encoding: "utf8" });
  const output = `${res.stdout ?? ""}${res.stderr ?? ""}`;
  assert.equal(res.status, 0, `psql exited ${res.status}:\n${output}`);
  assert.match(output, /ALL INVOICE FOLIO DO-BLOCK TESTS COMPLETED/);
  assert.match(output, /I1 issuance: server totals, snapshots frozen, idempotency, per-hotel numbering/);
  assert.match(output, /I3 credit note: full reversal, original immutable\+preserved, idempotent replay/);
  assert.match(output, /I5 authorization: RPC allowed for member; issued rows immutable; anon\+service_role denied/);
  assert.match(output, /I6 credit idempotency/);
  assert.match(output, /I7 composite FK/);
  assert.match(output, /I8 checkout override/);
});

run("invoice: folio extras billed once, for their amount, released with the invoice", () => {
  applyHarness();
  const res = spawnSync("psql", ["-v", "ON_ERROR_STOP=1", URL as string, "-f", INVOICE_FOLIO_EXTRAS_SQL], { encoding: "utf8" });
  const output = `${res.stdout ?? ""}${res.stderr ?? ""}`;
  assert.equal(res.status, 0, `psql exited ${res.status}:\n${output}`);
  assert.match(output, /PASS FX folio extras/);
});

run("RKSV readiness: write-only provider credentials, card is a Barumsatz", () => {
  applyHarness();
  const res = spawnSync("psql", ["-v", "ON_ERROR_STOP=1", URL as string, "-f", RKSV_READY_SQL], { encoding: "utf8" });
  const output = `${res.stdout ?? ""}${res.stderr ?? ""}`;
  assert.equal(res.status, 0, `psql exited ${res.status}:\n${output}`);
  assert.match(output, /PASS RK credentials write-only/);
  assert.match(output, /PASS RK POS card fiscal state/);
});

run("Ferienwohnungen: portfolio, https iCal feeds, channel bookings block PMS and online inventory", () => {
  applyHarness();
  const res = spawnSync("psql", ["-v", "ON_ERROR_STOP=1", URL as string, "-f", VACATION_RENTALS_SQL], { encoding: "utf8" });
  const output = `${res.stdout ?? ""}${res.stderr ?? ""}`;
  assert.equal(res.status, 0, `psql exited ${res.status}:\n${output}`);
  assert.match(output, /PASS VR portfolio, https feeds, channel blocks/);
  assert.match(output, /PASS VR public booking respects channel bookings/);
  assert.match(output, /PASS VR export tokens/);
});

run("check-in is refused while the previous guest is still in the room", () => {
  applyHarness();
  const res = spawnSync("psql", ["-v", "ON_ERROR_STOP=1", URL as string, "-f", CHECKIN_ROOM_OCCUPIED_SQL], { encoding: "utf8" });
  const output = `${res.stdout ?? ""}${res.stderr ?? ""}`;
  assert.equal(res.status, 0, `psql exited ${res.status}:\n${output}`);
  assert.match(output, /PASS CO room occupied check-in/);
});

run("Ferienwohnungen operations: turnover jobs, self check-in links, owner entries, municipal city tax, deposits, cleaning digest, owner portal, automation", () => {
  applyHarness();
  const res = spawnSync("psql", ["-v", "ON_ERROR_STOP=1", URL as string, "-f", VR_OPERATIONS_SQL], { encoding: "utf8" });
  const output = `${res.stdout ?? ""}${res.stderr ?? ""}`;
  assert.equal(res.status, 0, `psql exited ${res.status}:\n${output}`);
  assert.match(output, /PASS VO turnover jobs/);
  assert.match(output, /PASS VO self check-in links/);
  assert.match(output, /PASS VO reveal hours/);
  assert.match(output, /PASS VO owner entries/);
  assert.match(output, /PASS VO municipal city tax/);
  assert.match(output, /PASS VO deposits/);
  assert.match(output, /PASS VO cleaning digest log/);
  assert.match(output, /PASS VO owner portal links/);
  assert.match(output, /PASS VO automation/);
});

// Seed a checked-in reservation with a single-item draft invoice; returns the invoice id.
function seedDraftInvoice(rid: string, invId: string, gross: number) {
  psql(
    `select set_config('request.jwt.claim.sub','${U1}',false);` +
      `update public.hotels set legal_name='A GmbH', legal_address='Main 1', address_zip='1010', address_city='Wien', country='AT', tax_id='ATU1', currency='EUR' where id='${HA}';` +
      `insert into public.reservations (id,hotel_id,room_id,primary_guest_id,status,check_in,check_out,adults,children,reservation_type) values ` +
      `('${rid}','${HA}','${R101}','${GA1}','checked_in','2032-01-10','2032-01-12',1,0,'overnight');` +
      `insert into public.invoices (id,hotel_id,reservation_id,type,status,currency,bill_to_name) values ` +
      `('${invId}','${HA}','${rid}','invoice','draft','EUR','Ada');` +
      `insert into public.invoice_items (invoice_id,hotel_id,description,kind,quantity,unit_price_gross_cents,tax_rate_percent,line_gross_cents,sort_order) values ` +
      `('${invId}','${HA}','Room','accommodation',1,${gross},10,${gross},0);`,
  );
}

run("two concurrent invoice issuances of different drafts receive different gapless numbers", async () => {
  applyHarness();
  const rid = "ca111111-0000-0000-0000-0000000000f1";
  const invA = "da111111-0000-0000-0000-0000000000a1";
  const invB = "da111111-0000-0000-0000-0000000000b1";
  psql(
    `select set_config('request.jwt.claim.sub','${U1}',false);` +
      `update public.hotels set legal_name='A GmbH', legal_address='Main 1', address_zip='1010', address_city='Wien', country='AT', tax_id='ATU1', currency='EUR' where id='${HA}';` +
      `insert into public.reservations (id,hotel_id,room_id,primary_guest_id,status,check_in,check_out,adults,children,reservation_type) values ` +
      `('${rid}','${HA}','${R101}','${GA1}','checked_in','2032-02-10','2032-02-12',1,0,'overnight');` +
      `insert into public.invoices (id,hotel_id,reservation_id,type,status,currency,bill_to_name) values ` +
      `('${invA}','${HA}','${rid}','invoice','draft','EUR','Ada'),('${invB}','${HA}','${rid}','invoice','draft','EUR','Alan');` +
      `insert into public.invoice_items (invoice_id,hotel_id,description,kind,quantity,unit_price_gross_cents,tax_rate_percent,line_gross_cents,sort_order) values ` +
      `('${invA}','${HA}','Room','accommodation',1,10000,10,10000,0),('${invB}','${HA}','Room','accommodation',1,20000,10,20000,0);`,
  );
  // Two DIFFERENT drafts must carry DIFFERENT idempotency keys to both succeed —
  // the same key across different drafts is the conflict case tested separately below.
  const issue = (inv: string, key: string) =>
    spawnPsql(
      `select set_config('request.jwt.claim.sub','${U1}',false);` +
        `select public.issue_invoice('${inv}','${key}')->>'invoice_number';`,
    );
  const [a, b] = await Promise.all([issue(invA, "concurrent-number-key-a"), issue(invB, "concurrent-number-key-b")]);
  assert.equal(a.code, 0, `issue A failed: ${a.err}`);
  assert.equal(b.code, 0, `issue B failed: ${b.err}`);
  const numA = lastLine(a.out);
  const numB = lastLine(b.out);
  assert.match(numA, /^\d{4}-\d{4}$/);
  assert.match(numB, /^\d{4}-\d{4}$/);
  assert.notEqual(numA, numB, "concurrent issuances must not share a number");
  const distinct = psql(`select count(distinct invoice_number)||'/'||count(*) from public.invoices where hotel_id='${HA}' and invoice_number is not null;`).trim();
  assert.equal(distinct, "2/2", "no duplicate invoice number");
});

run("two concurrent issuances of different drafts sharing one key: exactly one wins, the loser is a controlled PT431 and only one number is committed", async () => {
  applyHarness();
  const rid = "ca111111-0000-0000-0000-0000000000f4";
  const invA = "da111111-0000-0000-0000-0000000000c1";
  const invB = "da111111-0000-0000-0000-0000000000c2";
  psql(
    `select set_config('request.jwt.claim.sub','${U1}',false);` +
      `update public.hotels set legal_name='A GmbH', legal_address='Main 1', address_zip='1010', address_city='Wien', country='AT', tax_id='ATU1', currency='EUR' where id='${HA}';` +
      `insert into public.reservations (id,hotel_id,room_id,primary_guest_id,status,check_in,check_out,adults,children,reservation_type) values ` +
      `('${rid}','${HA}','${R101}','${GA1}','checked_in','2032-03-10','2032-03-12',1,0,'overnight');` +
      `insert into public.invoices (id,hotel_id,reservation_id,type,status,currency,bill_to_name) values ` +
      `('${invA}','${HA}','${rid}','invoice','draft','EUR','Ada'),('${invB}','${HA}','${rid}','invoice','draft','EUR','Alan');` +
      `insert into public.invoice_items (invoice_id,hotel_id,description,kind,quantity,unit_price_gross_cents,tax_rate_percent,line_gross_cents,sort_order) values ` +
      `('${invA}','${HA}','Room','accommodation',1,10000,10,10000,0),('${invB}','${HA}','Room','accommodation',1,20000,10,20000,0);`,
  );
  const issue = (inv: string) =>
    spawnPsql(
      `select set_config('request.jwt.claim.sub','${U1}',false);` +
        `select public.issue_invoice('${inv}','same-key-race')->>'invoice_number';`,
    );
  const [a, b] = await Promise.all([issue(invA), issue(invB)]);
  const results = [a, b];
  const ok = results.filter((r) => r.code === 0);
  const failed = results.filter((r) => r.code !== 0);
  assert.equal(ok.length, 1, `exactly one issuance should succeed (got ${ok.length})`);
  assert.equal(failed.length, 1, `exactly one issuance should fail (got ${failed.length})`);
  // The loser is a controlled idempotency conflict, never a raw unique violation (23505).
  assert.match(failed[0].err, /PT431|invoice_idempotency_conflict/, `loser must be a controlled conflict: ${failed[0].err}`);
  assert.doesNotMatch(failed[0].err, /23505/, `loser must not surface a raw unique violation: ${failed[0].err}`);
  // Exactly one invoice issued and the gapless counter advanced exactly once.
  assert.equal(psql(`select count(*) from public.invoices where hotel_id='${HA}' and status='issued';`).trim(), "1", "exactly one invoice issued");
  assert.equal(psql(`select last_number from public.invoice_sequences where hotel_id='${HA}';`).trim(), "1", "number counter must advance only once");
});

run("two concurrent duplicate issuances (same draft, same key) issue exactly one number", async () => {
  applyHarness();
  const rid = "ca111111-0000-0000-0000-0000000000f2";
  const inv = "da111111-0000-0000-0000-0000000000a2";
  seedDraftInvoice(rid, inv, 15000);
  const issue = () =>
    spawnPsql(
      `select set_config('request.jwt.claim.sub','${U1}',false);` +
        `select public.issue_invoice('${inv}','dup-key')->>'invoice_number';`,
    );
  const [a, b] = await Promise.all([issue(), issue()]);
  assert.equal(a.code, 0, `first issue failed: ${a.err}`);
  assert.equal(b.code, 0, `second issue failed: ${b.err}`);
  assert.equal(lastLine(a.out), lastLine(b.out), "both callers must receive the same invoice number");
  // The sequence counter advanced exactly once.
  assert.equal(psql(`select last_number from public.invoice_sequences where hotel_id='${HA}';`).trim(), "1", "number counter must advance only once");
  assert.equal(psql(`select count(*) from public.invoices where id='${inv}' and status='issued';`).trim(), "1");
});

run("concurrent payment and checkout on the same reservation resolve to one consistent state", async () => {
  applyHarness();
  const rid = "ca111111-0000-0000-0000-0000000000f3";
  const inv = "da111111-0000-0000-0000-0000000000a3";
  seedDraftInvoice(rid, inv, 30000);
  psql(`select set_config('request.jwt.claim.sub','${U1}',false); select public.issue_invoice('${inv}','k3');`);
  const pay = spawnPsql(
    `select set_config('request.jwt.claim.sub','${U1}',false);` +
      `select public.create_pms_payment('${HA}','${rid}','${inv}','charge','card',30000,'','','pay-race')->>'payment_id';`,
  );
  const checkout = spawnPsql(
    `select set_config('request.jwt.claim.sub','${U1}',false);` +
      `select public.checkout_reservation('${HA}','${rid}',false,null)->>'status';`,
  );
  const [p, c] = await Promise.all([pay, checkout]);
  // The payment always succeeds; the checkout either wins the race and is blocked
  // (balance due, exit 3) or loses it and succeeds after the payment cleared.
  assert.equal(p.code, 0, `payment failed: ${p.err}`);
  const status = psql(`select status from public.reservations where id='${rid}';`).trim();
  assert.ok(status === "checked_in" || status === "checked_out", `unexpected status ${status}`);
  if (status === "checked_out") {
    assert.equal(c.code, 0, "a successful checkout must have exited cleanly");
  } else {
    assert.match(c.err, /PT443|checkout_balance_due/, "a blocked checkout must report balance due");
  }
  // Exactly one payment row regardless of who won.
  assert.equal(psql(`select count(*) from public.payments where hotel_id='${HA}' and idempotency_key='pay-race';`).trim(), "1");
});

// ── Reception quick create: guest → reservation → calendar (this PR) ─────────
// Proves the reservation dialog's data path end-to-end at the database layer:
// a freshly created guest is immediately usable, cross-hotel ids are rejected
// atomically, overlaps stay impossible and duplicate concurrent submissions
// commit exactly one reservation.

const GB1 = "b9111111-0000-0000-0000-000000000001"; // hotel B guest (seed)
const RB201 = "b0111111-0000-0000-0000-000000000201"; // hotel B room (seed)

function createReservationSql(opts: {
  hotelId: string;
  roomId: string | null;
  guestId: string;
  checkIn: string;
  checkOut: string;
  status?: string;
}) {
  const room = opts.roomId ? `'${opts.roomId}'` : "null";
  return (
    `select set_config('request.jwt.claim.sub','${U1}',false);` +
    `select public.create_pms_reservation('${opts.hotelId}',${room},'${opts.status ?? "confirmed"}',` +
    `'${opts.checkIn}','${opts.checkOut}',2,0,null,'overnight',` +
    `null,null,null,null,null,null,null,'${opts.guestId}',null,'[]'::jsonb)->>'reservation_id';`
  );
}

run("a just-created guest is immediately usable: the reservation binds that exact id and the calendar query returns it", async () => {
  applyHarness();
  // Inline creation (same insert + full-row return shape as createReceptionGuest).
  const guestId = lastLine(
    psql(
      `select set_config('request.jwt.claim.sub','${U1}',false);` +
        `insert into public.guests (hotel_id, first_name, last_name, email, phone) values ` +
        `('${HA}','Yeni','Misafir','yeni@example.com','+90 555 111 22 33') returning id;`,
    ),
  );
  assert.equal(guestId.length, 36, `guest insert must return the id (got '${guestId}')`);
  // No search round-trip, no refresh: the id goes straight into the atomic RPC.
  const created = await spawnPsql(
    createReservationSql({ hotelId: HA, roomId: R101, guestId, checkIn: "2033-05-01", checkOut: "2033-05-03" }),
  );
  assert.equal(created.code, 0, `reservation with fresh guest failed: ${created.err}`);
  const reservationId = lastLine(created.out);
  assert.equal(reservationId.length, 36);
  // The committed row carries EXACTLY the selected guest id — never a lookalike.
  assert.equal(
    psql(`select primary_guest_id from public.reservations where id='${reservationId}';`).trim(),
    guestId,
    "primary_guest_id must equal the selected guest id",
  );
  // The reception-page calendar query (reservations + joined guest) sees it.
  const calendarRow = psql(
    `select r.id || '|' || g.first_name || ' ' || g.last_name ` +
      `from public.reservations r join public.guests g on g.id = r.primary_guest_id ` +
      `where r.hotel_id='${HA}' and r.check_in < '2033-05-15' and r.check_out > '2033-04-20';`,
  ).trim();
  assert.equal(calendarRow, `${reservationId}|Yeni Misafir`, "calendar query must show the new guest's name");
});

run("cross-hotel guest and room ids are rejected atomically with the typed tenant error", async () => {
  applyHarness();
  // Hotel B's guest submitted for hotel A → pms_invalid_tenant_reference.
  const crossGuest = await spawnPsql(
    createReservationSql({ hotelId: HA, roomId: R101, guestId: GB1, checkIn: "2033-06-01", checkOut: "2033-06-03" }),
  );
  assert.notEqual(crossGuest.code, 0, "cross-hotel guest must be rejected");
  assert.match(crossGuest.err, /PT403|pms_invalid_tenant_reference/, `typed tenant error expected: ${crossGuest.err}`);
  // Hotel B's room submitted for hotel A → same rejection.
  const crossRoom = await spawnPsql(
    createReservationSql({ hotelId: HA, roomId: RB201, guestId: GA1, checkIn: "2033-06-01", checkOut: "2033-06-03" }),
  );
  assert.notEqual(crossRoom.code, 0, "cross-hotel room must be rejected");
  assert.match(crossRoom.err, /PT403|pms_invalid_tenant_reference/, `typed tenant error expected: ${crossRoom.err}`);
  // Nothing was written by either attempt.
  assert.equal(
    psql(`select count(*) from public.reservations where hotel_id='${HA}' and check_in='2033-06-01';`).trim(),
    "0",
    "rejected attempts must not leave partial rows",
  );
});

run("an overlapping confirmed reservation on the same room is rejected and the first stays intact", async () => {
  applyHarness();
  const first = await spawnPsql(
    createReservationSql({ hotelId: HA, roomId: R101, guestId: GA1, checkIn: "2033-07-01", checkOut: "2033-07-04" }),
  );
  assert.equal(first.code, 0, `first reservation failed: ${first.err}`);
  const second = await spawnPsql(
    createReservationSql({ hotelId: HA, roomId: R101, guestId: GA2, checkIn: "2033-07-03", checkOut: "2033-07-05" }),
  );
  assert.notEqual(second.code, 0, "overlap must be rejected");
  assert.match(second.err, /PT410|pms_room_unavailable|23P01/, `typed availability error expected: ${second.err}`);
  assert.equal(
    psql(`select count(*) from public.reservations where hotel_id='${HA}' and room_id='${R101}' and check_in>='2033-07-01' and check_in<'2033-07-31';`).trim(),
    "1",
  );
  // Back-to-back is still fine: check-out day is free for the next arrival.
  const backToBack = await spawnPsql(
    createReservationSql({ hotelId: HA, roomId: R101, guestId: GA2, checkIn: "2033-07-04", checkOut: "2033-07-06" }),
  );
  assert.equal(backToBack.code, 0, `back-to-back reservation failed: ${backToBack.err}`);
});

run("two concurrent duplicate quick-form submissions commit exactly one reservation (availability race)", async () => {
  applyHarness();
  const submit = () =>
    spawnPsql(
      createReservationSql({ hotelId: HA, roomId: R101, guestId: GA1, checkIn: "2033-08-01", checkOut: "2033-08-03" }),
    );
  const [a, b] = await Promise.all([submit(), submit()]);
  const okResults = [a, b].filter((r) => r.code === 0);
  const failed = [a, b].filter((r) => r.code !== 0);
  assert.equal(okResults.length, 1, `exactly one submission should commit (got ${okResults.length}: ${a.err} / ${b.err})`);
  assert.equal(failed.length, 1);
  // The loser gets the availability rejection (PT410 pre-check or the room_stays
  // exclusion constraint 23P01 when both passed the pre-check simultaneously) —
  // the app layer maps both to the same typed room_unavailable error.
  assert.match(failed[0].err, /PT410|pms_room_unavailable|23P01|exclusion/, `typed conflict expected: ${failed[0].err}`);
  assert.equal(
    psql(`select count(*) from public.reservations where hotel_id='${HA}' and room_id='${R101}' and check_in='2033-08-01';`).trim(),
    "1",
    "the race must never produce two reservations",
  );
});

// ── user_view_profiles: RLS ownership + tenant isolation (this PR) ───────────

const U3_STAFF = "33333333-0000-0000-0000-000000000003"; // staff member of hotel A

function asUser(uid: string, sql: string): string {
  return psql(
    `begin; select set_config('request.jwt.claim.sub','${uid}',true); set local role authenticated; ${sql}; commit;`,
  );
}
function asUserExpectFail(uid: string, sql: string) {
  return spawnPsql(
    `begin; select set_config('request.jwt.claim.sub','${uid}',true); set local role authenticated; ${sql}; commit;`,
  );
}

run("view profiles: personal ownership, cross-tenant denial, hotel-scope roles and default uniqueness", async () => {
  applyHarness();
  // Seed a plain staff member in hotel A (superuser writes bypass RLS).
  psql(
    `insert into auth.users (id, email) values ('${U3_STAFF}','staff@example.com');` +
      `insert into public.hotel_members (hotel_id, user_id, role) values ('${HA}','${U3_STAFF}','staff');`,
  );

  // U1 (hotel A owner) saves a personal profile.
  asUser(U1, `insert into public.user_view_profiles (hotel_id,user_id,module_key,name,scope,configuration) values ('${HA}','${U1}','reservations','Benim Görünümüm','personal','{"version":1}'::jsonb)`);
  assert.equal(lastLine(asUser(U1, `select count(*) from public.user_view_profiles`)), "1", "owner must read own profile");

  // Another hotel's user sees nothing and cannot modify it.
  assert.equal(lastLine(asUser("22222222-0000-0000-0000-000000000002", `select count(*) from public.user_view_profiles`)), "0", "cross-tenant read must be empty");
  asUser("22222222-0000-0000-0000-000000000002", `update public.user_view_profiles set name='HACKED' where hotel_id='${HA}'`);
  assert.equal(
    lastLine(psql(`select name from public.user_view_profiles where hotel_id='${HA}' limit 1;`)),
    "Benim Görünümüm",
    "cross-tenant update must not change the row",
  );

  // A different member of the SAME hotel cannot see a personal profile either.
  assert.equal(lastLine(asUser(U3_STAFF, `select count(*) from public.user_view_profiles`)), "0", "personal profile is private");

  // Hotel-shared profile: owner writes, staff reads but cannot write.
  asUser(U1, `insert into public.user_view_profiles (hotel_id,user_id,module_key,name,scope,configuration) values ('${HA}',null,'reservations','Otel Görünümü','hotel','{"version":1}'::jsonb)`);
  assert.equal(lastLine(asUser(U3_STAFF, `select count(*) from public.user_view_profiles where scope='hotel'`)), "1", "staff must read hotel profile");
  const staffWrite = await asUserExpectFail(U3_STAFF, `insert into public.user_view_profiles (hotel_id,user_id,module_key,name,scope,configuration) values ('${HA}',null,'reservations','Staff Denemesi','hotel','{"version":1}'::jsonb)`);
  assert.notEqual(staffWrite.code, 0, "staff hotel-scope write must be rejected");
  assert.match(staffWrite.err, /row-level security|violates/i);
  // Hotel B's owner cannot see hotel A's shared profile.
  assert.equal(lastLine(asUser("22222222-0000-0000-0000-000000000002", `select count(*) from public.user_view_profiles where scope='hotel'`)), "0");

  // Exactly one personal default per user/hotel/module.
  asUser(U1, `update public.user_view_profiles set is_default=true where name='Benim Görünümüm'`);
  const secondDefault = await asUserExpectFail(U1, `insert into public.user_view_profiles (hotel_id,user_id,module_key,name,scope,configuration,is_default) values ('${HA}','${U1}','reservations','İkinci','personal','{"version":1}'::jsonb,true)`);
  assert.notEqual(secondDefault.code, 0, "second personal default must be rejected");
  assert.match(secondDefault.err, /user_view_profiles_one_default|duplicate key/i);

  // Malformed scope/owner combinations are rejected by the CHECK constraint.
  const badScope = await spawnPsql(`insert into public.user_view_profiles (hotel_id,user_id,module_key,name,scope,configuration) values ('${HA}',null,'reservations','Sahipsiz','personal','{}'::jsonb);`);
  assert.notEqual(badScope.code, 0, "personal profile without owner must be rejected");
  assert.match(badScope.err, /scope_owner|check constraint/i);

  // Duplicate name for the same owner is rejected.
  const dupName = await asUserExpectFail(U1, `insert into public.user_view_profiles (hotel_id,user_id,module_key,name,scope,configuration) values ('${HA}','${U1}','reservations','benim görünümüm','personal','{"version":1}'::jsonb)`);
  assert.notEqual(dupName.code, 0, "duplicate profile name must be rejected");

  // Default SWITCHING (clear old → set new) always leaves exactly one default;
  // the partial unique index rejects a state with two.
  asUser(U1, `insert into public.user_view_profiles (hotel_id,user_id,module_key,name,scope,configuration) values ('${HA}','${U1}','reservations','Gündüz','personal','{"version":1}'::jsonb)`);
  asUser(U1, `update public.user_view_profiles set is_default=false where is_default; update public.user_view_profiles set is_default=true where name='Gündüz'`);
  assert.equal(
    lastLine(asUser(U1, `select count(*) from public.user_view_profiles where is_default`)),
    "1",
    "switching the default must leave exactly one default",
  );
  assert.equal(lastLine(asUser(U1, `select name from public.user_view_profiles where is_default`)), "Gündüz");

  // The migration re-runs idempotently.
  psqlFile(path.join(MIGRATIONS, "20260720102851_user_view_profiles.sql"));
});

// ── front-office role authorization (this PR) ────────────────────────────────

// Role members added on top of the seed (owner U1 already exists).
const U_MANAGER = "44444444-0000-0000-0000-000000000004";
const U_FRONT = "55555555-0000-0000-0000-000000000005";
const U_HOUSE = "66666666-0000-0000-0000-000000000006";
const U_ACCT = "77777777-0000-0000-0000-000000000007";
const U_STAFF = "88888888-0000-0000-0000-000000000008";

function seedRoleMembers() {
  psql(
    `insert into auth.users (id,email) values ` +
      `('${U_MANAGER}','m@a'),('${U_FRONT}','f@a'),('${U_HOUSE}','h@a'),('${U_ACCT}','ac@a'),('${U_STAFF}','s@a') on conflict do nothing;` +
      `insert into public.hotel_members (hotel_id,user_id,role) values ` +
      `('${HA}','${U_MANAGER}','manager'),('${HA}','${U_FRONT}','front_office'),('${HA}','${U_HOUSE}','housekeeping'),` +
      `('${HA}','${U_ACCT}','accounting'),('${HA}','${U_STAFF}','staff') on conflict do nothing;`,
  );
}

run("role helpers, capability probe and safe pristine-delete pass their SQL assertions", () => {
  applyHarness();
  // Self-contained: seeds its own role members and asserts via DO blocks.
  psqlFile(ROLE_AUTHZ_SQL);
});

run("hardening: direct-RPC + direct-Data-API + membership-hierarchy bypasses are all rejected", () => {
  applyHarness();
  psqlFile(AUTHZ_HARDENING_SQL);
});

run("RLS by role: no direct reservation DELETE, housekeeping-only room state, no self-escalation", async () => {
  applyHarness();
  seedRoleMembers();

  // A reservation to attack (created through the hardened RPC as owner). The
  // batch prints the set_config value first, then the reservation id (last line).
  const rid = lastLine(psql(
    `select set_config('request.jwt.claim.sub','${U1}',false);` +
      `select public.create_pms_reservation('${HA}','${R101}','confirmed','2034-02-01','2034-02-03',1,0,null,'overnight',` +
      `null,null,null,null,null,null,null,'${GA1}',null,null)->>'reservation_id';`,
  ));

  // Direct authenticated DELETE on reservations is denied for EVERY role — the
  // broad delete policy is gone; deletion is only the pristine RPC. RLS filters
  // the row out of the DELETE, so 0 rows are removed and the reservation stays.
  for (const uid of [U1, U_MANAGER, U_FRONT, U_ACCT, U_STAFF, U_HOUSE]) {
    asUser(uid, `delete from public.reservations where id='${rid}'`);
    assert.equal(
      psql(`select count(*) from public.reservations where id='${rid}';`).trim(),
      "1",
      `direct delete must not remove the reservation (role user ${uid})`,
    );
  }

  // Housekeeping may NO LONGER update the rooms row directly (that allowed
  // editing number/category). The direct UPDATE is filtered → 0 rows.
  psql(`update public.rooms set housekeeping_status='clean' where id='${R101}';`); // reset (superuser)
  asUser(U_HOUSE, `update public.rooms set housekeeping_status='dirty' where id='${R101}'`);
  assert.equal(
    psql(`select housekeeping_status from public.rooms where id='${R101}';`).trim(),
    "clean",
    "housekeeping cannot direct-update rooms",
  );
  // Housekeeping changes state ONLY through the narrow column-safe RPC.
  asUser(U_HOUSE, `select public.set_room_housekeeping_status('${HA}','${R101}','dirty')`);
  assert.equal(
    psql(`select housekeeping_status from public.rooms where id='${R101}';`).trim(),
    "dirty",
    "housekeeping changes state via the narrow RPC",
  );
  // Staff cannot use the RPC.
  const staffRoom = await spawnPsql(
    `begin; select set_config('request.jwt.claim.sub','${U_STAFF}',true); set local role authenticated; select public.set_room_housekeeping_status('${HA}','${R101}','clean'); commit;`,
  );
  assert.notEqual(staffRoom.code, 0, "staff cannot change room state via the RPC");
  assert.equal(psql(`select housekeeping_status from public.rooms where id='${R101}';`).trim(), "dirty");

  // No self-escalation: staff cannot promote their own membership to owner.
  asUser(U_STAFF, `update public.hotel_members set role='owner' where hotel_id='${HA}' and user_id='${U_STAFF}'`);
  assert.equal(
    psql(`select role from public.hotel_members where hotel_id='${HA}' and user_id='${U_STAFF}';`).trim(),
    "staff",
    "a member cannot change their own role",
  );

  // A manager cannot escalate themselves either (own-row update blocked).
  asUser(U_MANAGER, `update public.hotel_members set role='owner' where hotel_id='${HA}' and user_id='${U_MANAGER}'`);
  assert.equal(
    psql(`select role from public.hotel_members where hotel_id='${HA}' and user_id='${U_MANAGER}';`).trim(),
    "manager",
    "even a manager cannot self-escalate",
  );

  // anon is denied execute on the role helpers (revoked from anon + public).
  const anonRole = await spawnPsql(
    `begin; select set_config('request.jwt.claim.sub','${U_STAFF}',true); set local role anon; select public.has_hotel_role('${HA}', array['owner']); commit;`,
  );
  assert.notEqual(anonRole.code, 0, "anon must not execute has_hotel_role");
});

// ── front-office authorization hardening CORRECTIONS (this PR follow-up) ──────

const R102 = "a0111111-0000-0000-0000-000000000102";
const R103 = "a0111111-0000-0000-0000-000000000103";
// RB201 (hotel B room) is declared earlier in this file.
const CORRECTIONS_SQL = path.join(MIGRATIONS, "20260721160000_front_office_authz_hardening_corrections.sql");
const FINANCIAL_SQL = path.join(MIGRATIONS, "20260721170000_front_office_financial_transaction_hardening.sql");

// create_pms_reservation via a role user; returns the reservation id or "" on failure.
function createAs(uid: string, room: string | null, checkIn: string, checkOut: string): string {
  const roomArg = room ? `'${room}'` : "null";
  return lastLine(asUser(
    uid,
    `select public.create_pms_reservation('${HA}',${roomArg},'confirmed','${checkIn}','${checkOut}',1,0,null,'overnight',` +
      `null,null,null,null,null,null,null,'${GA1}',null,null)->>'reservation_id'`,
  ));
}

run("corrections: create-RPC role gate + direct reservation INSERT denial + cross-hotel", async () => {
  applyHarness();
  seedRoleMembers();

  // owner / manager / front_office may create through the RPC.
  for (const uid of [U1, U_MANAGER, U_FRONT]) {
    const rid = createAs(uid, null, "2040-01-01", "2040-01-03");
    assert.match(rid, /^[0-9a-f-]{36}$/, `create RPC must succeed for ${uid}`);
  }
  // accounting / housekeeping / staff are rejected by the RPC's internal gate.
  for (const uid of [U_ACCT, U_HOUSE, U_STAFF]) {
    const res = await asUserExpectFail(
      uid,
      `select public.create_pms_reservation('${HA}',null,'confirmed','2040-02-01','2040-02-03',1,0,null,'overnight',null,null,null,null,null,null,null,'${GA1}',null,null)`,
    );
    assert.notEqual(res.code, 0, `create RPC must reject ${uid}`);
    assert.match(res.err, /reservation_create_forbidden/, `${uid} rejected with typed code`);
  }
  // cross-hotel: hotel A's owner cannot create in hotel B (non-member → PT401).
  const cross = await asUserExpectFail(
    U1,
    `select public.create_pms_reservation('bbbbbbbb-0000-0000-0000-00000000000b',null,'confirmed','2040-03-01','2040-03-03',1,0,null,'overnight',null,null,null,null,null,null,null,'b9111111-0000-0000-0000-000000000001',null,null)`,
  );
  assert.notEqual(cross.code, 0, "cross-hotel create must be rejected");

  // Direct authenticated INSERT into reservations is denied for EVERY role (no
  // INSERT policy — RLS filters the write → 0 rows, no partial creation).
  for (const uid of [U1, U_MANAGER, U_FRONT, U_ACCT, U_HOUSE, U_STAFF]) {
    const before = psql(`select count(*) from public.reservations;`).trim();
    await asUserExpectFail(
      uid,
      `insert into public.reservations (hotel_id,primary_guest_id,status,check_in,check_out,adults,children,reservation_type) values ('${HA}','${GA1}','confirmed','2041-01-01','2041-01-02',1,0,'overnight')`,
    );
    assert.equal(psql(`select count(*) from public.reservations;`).trim(), before, `direct INSERT by ${uid} must add no row`);
  }
});

run("corrections: checkout is reachable ONLY through checkout_reservation", async () => {
  applyHarness();
  seedRoleMembers();

  // A checked-in, zero-balance reservation to depart.
  const rid = createAs(U1, R101, "2014-01-01", "2014-01-03");
  asUser(U1, `select public.transition_pms_reservation('${HA}','${rid}','checked_in',null,null)`);

  // Direct generic transition to checked_out is rejected for EVERY role, incl.
  // accounting (the bypass this closes) and owner/manager/front_office.
  for (const uid of [U1, U_MANAGER, U_FRONT, U_ACCT, U_HOUSE, U_STAFF]) {
    const res = await asUserExpectFail(uid, `select public.transition_pms_reservation('${HA}','${rid}','checked_out',null,null)`);
    assert.notEqual(res.code, 0, `direct checked_out transition must reject ${uid}`);
    assert.match(res.err, /checkout_must_use_checkout_rpc/, `${uid} gets the marker-required error`);
    assert.equal(psql(`select status from public.reservations where id='${rid}';`).trim(), "checked_in", "reservation not departed by the bypass");
  }

  // Accounting cannot perform a NORMAL (zero-balance) checkout through the wrapper.
  const acct = await asUserExpectFail(U_ACCT, `select public.checkout_reservation('${HA}','${rid}',false,null)`);
  assert.notEqual(acct.code, 0, "accounting cannot do a normal checkout");
  assert.equal(psql(`select status from public.reservations where id='${rid}';`).trim(), "checked_in");

  // Front office CAN, through the wrapper.
  asUser(U_FRONT, `select public.checkout_reservation('${HA}','${rid}',false,null)`);
  assert.equal(psql(`select status from public.reservations where id='${rid}';`).trim(), "checked_out", "front office departs via the wrapper");
});

run("financial: direct folio INSERT denied for EVERY role (postings are RPC-only)", async () => {
  applyHarness();
  seedRoleMembers();
  const rid = createAs(U1, R101, "2043-01-01", "2043-01-03");

  // Post-financial-hardening the folio INSERT policy is GONE — a direct Data API
  // insert changes nothing for ANY role, including owner/accounting/front_office.
  for (const uid of [U1, U_MANAGER, U_FRONT, U_ACCT, U_HOUSE, U_STAFF]) {
    const before = psql(`select count(*) from public.folio_entries where reservation_id='${rid}';`).trim();
    await asUserExpectFail(
      uid,
      `insert into public.folio_entries (hotel_id,reservation_id,entry_type,description,amount_cents) values ('${HA}','${rid}','charge','x',1000)`,
    );
    assert.equal(
      psql(`select count(*) from public.folio_entries where reservation_id='${rid}';`).trim(),
      before,
      `direct folio insert by ${uid} must add no row`,
    );
  }
});

run("corrections: invoices & items — housekeeping/staff cannot direct-write drafts", async () => {
  applyHarness();
  seedRoleMembers();
  const rid = createAs(U1, R101, "2044-01-01", "2044-01-03");
  // Owner seeds a draft invoice (allowed).
  const inv = lastLine(asUser(
    U1,
    `insert into public.invoices (hotel_id,reservation_id,type,status,currency,bill_to_name) values ('${HA}','${rid}','invoice','draft','EUR','X') returning id`,
  ));
  assert.match(inv, /^[0-9a-f-]{36}$/, "owner may create a draft invoice");

  for (const uid of [U_HOUSE, U_STAFF]) {
    const invRes = await asUserExpectFail(
      uid,
      `insert into public.invoices (hotel_id,reservation_id,type,status,currency,bill_to_name) values ('${HA}','${rid}','invoice','draft','EUR','Y')`,
    );
    assert.notEqual(invRes.code, 0, `${uid} cannot create a draft invoice`);
    const itemRes = await asUserExpectFail(
      uid,
      `insert into public.invoice_items (invoice_id,hotel_id,description,kind,quantity,unit_price_gross_cents,tax_rate_percent,line_gross_cents) values ('${inv}','${HA}','x','extra',1,100,0,100)`,
    );
    assert.notEqual(itemRes.code, 0, `${uid} cannot add an invoice item`);
  }
  // front office may add a draft item.
  const foItem = await asUserExpectFail(
    U_FRONT,
    `insert into public.invoice_items (invoice_id,hotel_id,description,kind,quantity,unit_price_gross_cents,tax_rate_percent,line_gross_cents) values ('${inv}','${HA}','room','accommodation',1,100,0,100)`,
  );
  assert.equal(foItem.code, 0, "front office may add a draft invoice item");
});

run("corrections: atomic batch housekeeping (all-or-nothing, dedupe, role gate)", async () => {
  applyHarness();
  seedRoleMembers();
  const reset = () => psql(`update public.rooms set housekeeping_status='clean' where hotel_id='${HA}';`);
  const statusOf = (r: string) => psql(`select housekeeping_status from public.rooms where id='${r}';`).trim();

  // (a) three rooms all update; exact count returned.
  reset();
  const three = lastLine(asUser(U1, `select public.set_rooms_housekeeping_status('${HA}', array['${R101}','${R102}','${R103}']::uuid[], 'dirty')->>'updated'`));
  assert.equal(three, "3", "batch updates all three rooms");
  assert.equal(statusOf(R101), "dirty");
  assert.equal(statusOf(R102), "dirty");
  assert.equal(statusOf(R103), "dirty");

  // (b) one FOREIGN room rolls the whole batch back (no partial write).
  reset();
  const foreign = await asUserExpectFail(U1, `select public.set_rooms_housekeeping_status('${HA}', array['${R101}','${RB201}']::uuid[], 'dirty')`);
  assert.notEqual(foreign.code, 0, "foreign room fails the batch");
  assert.equal(statusOf(R101), "clean", "foreign-room batch left R101 untouched");

  // (c) one NONEXISTENT room rolls the whole batch back.
  reset();
  const ghost = await asUserExpectFail(U1, `select public.set_rooms_housekeeping_status('${HA}', array['${R101}','99999999-0000-0000-0000-000000000000']::uuid[], 'dirty')`);
  assert.notEqual(ghost.code, 0, "nonexistent room fails the batch");
  assert.equal(statusOf(R101), "clean", "nonexistent-room batch left R101 untouched");

  // (d) duplicate ids update once (count = 1, not 2).
  reset();
  const dup = lastLine(asUser(U1, `select public.set_rooms_housekeeping_status('${HA}', array['${R101}','${R101}']::uuid[], 'inspected')->>'updated'`));
  assert.equal(dup, "1", "duplicate ids collapse to one update");
  assert.equal(statusOf(R101), "inspected");

  // (e) invalid status changes nothing.
  reset();
  const bad = await asUserExpectFail(U1, `select public.set_rooms_housekeeping_status('${HA}', array['${R101}']::uuid[], 'banana')`);
  assert.notEqual(bad.code, 0, "invalid status is rejected");
  assert.equal(statusOf(R101), "clean", "invalid-status batch changed nothing");

  // (f) unauthorized roles (staff, accounting) change nothing; housekeeping may.
  reset();
  for (const uid of [U_STAFF, U_ACCT]) {
    const res = await asUserExpectFail(uid, `select public.set_rooms_housekeeping_status('${HA}', array['${R101}']::uuid[], 'dirty')`);
    assert.notEqual(res.code, 0, `${uid} cannot batch-update housekeeping`);
    assert.equal(statusOf(R101), "clean", `${uid} batch changed nothing`);
  }
  asUser(U_HOUSE, `select public.set_rooms_housekeeping_status('${HA}', array['${R101}','${R102}']::uuid[], 'dirty')`);
  assert.equal(statusOf(R101), "dirty");
  assert.equal(statusOf(R102), "dirty");
});

run("corrections: capability version monotonicity (greatest, never downgrade)", () => {
  applyHarness();
  const ver = () => psql(`select capability_version from public.application_capabilities where capability_key='front_office_role_authorization_hardening';`).trim();
  const roleAuthVer = () => psql(`select (public.front_office_capabilities()->'roleAuthorization'->>'version');`).trim();

  // The corrections migration set the hardening row to 2 and reports role authz
  // v3. Re-running the corrective migration is MONOTONIC: the upsert uses
  // greatest(), so the row stays 2 and the reported version stays 3 — never a
  // reset, no duplicate row.
  assert.equal(ver(), "2", "corrections bumped hardening capability to 2");
  assert.equal(roleAuthVer(), "3", "roleAuthorization reports 3 after corrections");
  psqlFile(CORRECTIONS_SQL);
  assert.equal(ver(), "2", "re-running the corrective migration keeps version 2 (greatest)");
  assert.equal(roleAuthVer(), "3", "roleAuthorization stays 3 on a corrective re-run");

  // The greatest() upsert semantics directly: 3+2→3, 2+2→2 (unchanged), 1+2→2.
  const probe = (existing: number, incoming: number, key: string) => {
    psql(`insert into public.application_capabilities(capability_key,capability_version,installed_by_migration) values ('${key}',${existing},'seed') on conflict (capability_key) do update set capability_version=${existing};`);
    psql(`insert into public.application_capabilities(capability_key,capability_version,installed_by_migration) values ('${key}',${incoming},'m') on conflict (capability_key) do update set capability_version = greatest(public.application_capabilities.capability_version, excluded.capability_version);`);
    return psql(`select capability_version from public.application_capabilities where capability_key='${key}';`).trim();
  };
  assert.equal(probe(3, 2, "mono_a"), "3", "existing 3 + incoming 2 stays 3");
  assert.equal(probe(2, 2, "mono_b"), "2", "existing 2 + incoming 2 unchanged");
  assert.equal(probe(1, 2, "mono_c"), "2", "existing 1 + incoming 2 upgrades to 2");
});

run("corrections: SQL authz manifest matches the TypeScript PERMISSION_MATRIX", () => {
  applyHarness();
  const manifest = JSON.parse(psql(`select public.front_office_authz_manifest();`).trim()) as Record<string, string[]>;
  for (const [permission, roles] of Object.entries(manifest)) {
    const tsRoles = [...rolesWithPermission(permission as HotelPermission)].sort();
    assert.deepEqual([...roles].sort(), tsRoles, `manifest role set for ${permission} must equal the TS matrix`);
  }
});

run("corrections migration: fails fast on a missing prerequisite (no partial apply)", () => {
  // Clean slate WITHOUT the role-authorization stack: apply bootstrap + only the
  // migrations up to (not incl.) role authorization, then run the corrective
  // migration directly. It must abort BEFORE making any change.
  psql("drop schema if exists public cascade; create schema public; drop schema if exists auth cascade;");
  psqlFile(path.join(HARNESS, "bootstrap.sql"));
  for (const f of readdirSync(MIGRATIONS).filter((n) => n.endsWith(".sql")).sort()) {
    if (f >= "20260720142531_front_office_role_authorization.sql") break;
    psqlFile(path.join(MIGRATIONS, f));
  }
  const res = spawnSync("psql", ["-v", "ON_ERROR_STOP=1", "-q", URL as string, "-f", CORRECTIONS_SQL], { encoding: "utf8" });
  assert.notEqual(res.status, 0, "corrective migration must fail without its prerequisites");
  assert.match(res.stderr, /migration_prerequisite_missing/, "it names the missing-prerequisite condition");
  // No new objects leaked in before the abort (transactional).
  assert.equal(psql(`select count(*) from pg_proc where proname='set_rooms_housekeeping_status';`).trim(), "0", "no partial apply");
});

run("financial migration: idempotent re-run (no dup policies/triggers/functions/capability rows, no downgrade)", () => {
  applyHarness(); // applies every migration incl. the latest financial one
  const countPolicies = () => psql(`select count(*) from pg_policy p join pg_class c on c.oid=p.polrelid where c.relname in ('folio_entries','payments','invoices','invoice_items','front_office_permission_roles');`).trim();
  const countTriggers = () => psql(`select count(*) from pg_trigger where tgname in ('enforce_folio_authz','enforce_invoice_authz','enforce_invoice_item_role','enforce_capability_no_downgrade') and not tgisinternal;`).trim();
  const countFns = () => psql(`select count(*) from pg_proc where proname in ('create_folio_charge','create_product_folio_charge','create_folio_correction','settle_pos_check_room_charge','post_pos_product_charges','pms_folio_txn_guard');`).trim();
  const countCapRows = () => psql(`select count(*) from public.application_capabilities;`).trim();
  const countPermRoles = () => psql(`select count(*) from public.front_office_permission_roles;`).trim();
  const folioInsertPolicies = () => psql(`select count(*) from pg_policy p join pg_class c on c.oid=p.polrelid where c.relname='folio_entries' and p.polcmd='a';`).trim();
  const p0 = countPolicies(), t0 = countTriggers(), f0 = countFns(), c0 = countCapRows(), pr0 = countPermRoles();
  assert.equal(folioInsertPolicies(), "0", "folio INSERT policy removed by the financial migration");
  // Re-apply the financial migration a second time.
  psqlFile(FINANCIAL_SQL);
  assert.equal(countPolicies(), p0, "no duplicate policies after a second run");
  assert.equal(countTriggers(), t0, "no duplicate triggers after a second run");
  assert.equal(countFns(), f0, "no duplicate functions after a second run");
  assert.equal(countCapRows(), c0, "no duplicate capability rows after a second run");
  assert.equal(countPermRoles(), pr0, "permission-roles rows are refreshed, not duplicated");
  assert.equal(folioInsertPolicies(), "0", "folio INSERT policy still absent after re-run");
  assert.equal(psql(`select capability_version from public.application_capabilities where capability_key='financial_transaction_hardening';`).trim(), "4", "no version downgrade on re-run (source-allocation set v4)");
});

run("financial: folio charge/correction RPC role matrix + idempotency + folio-lock + tenant", async () => {
  applyHarness();
  seedRoleMembers();
  const rid = createAs(U1, R101, "2045-01-01", "2045-01-03");
  const charge = (uid: string, key: string) =>
    asUserExpectFail(uid, `select public.create_folio_charge('${HA}','${rid}','Test',1,1000,0,null,null,null,null,null,null,null,'${key}')`);

  // Charge RPC: owner/manager/front_office/accounting succeed; housekeeping/staff denied.
  for (const uid of [U1, U_MANAGER, U_FRONT, U_ACCT]) {
    const res = await charge(uid, `k-${uid}`);
    assert.equal(res.code, 0, `${uid} may post a folio charge via the RPC`);
  }
  for (const uid of [U_HOUSE, U_STAFF]) {
    const res = await charge(uid, `k-${uid}`);
    assert.notEqual(res.code, 0, `${uid} cannot post a folio charge`);
    assert.match(res.err, /financial_transaction_forbidden/, `${uid} typed error`);
  }
  // Missing idempotency key → rejected.
  const noKey = await asUserExpectFail(U_FRONT, `select public.create_folio_charge('${HA}','${rid}','Test',1,1000,0,null,null,null,null,null,null,null,'')`);
  assert.notEqual(noKey.code, 0, "missing idempotency key rejected");
  assert.match(noKey.err, /folio_idempotency_key_required/, "typed key-required error");
  // Same key replays (one row, idempotent).
  const before = psql(`select count(*) from public.folio_entries where reservation_id='${rid}' and external_ref='charge:dupkey-01';`).trim();
  asUser(U_FRONT, `select public.create_folio_charge('${HA}','${rid}','Dup',1,500,0,null,null,null,null,null,null,null,'dupkey-01')`);
  asUser(U_FRONT, `select public.create_folio_charge('${HA}','${rid}','Dup',1,500,0,null,null,null,null,null,null,null,'dupkey-01')`);
  assert.equal(psql(`select count(*) from public.folio_entries where reservation_id='${rid}' and external_ref='charge:dupkey-01';`).trim(), String(Number(before) + 1), "same key posts exactly one entry");

  // Correction RPC: owner/manager/accounting succeed; front office denied.
  const correction = (uid: string, key: string) =>
    asUserExpectFail(uid, `select public.create_folio_correction('${HA}','${rid}',null,'discount',300,'Adj',null,null,null,null,'reason','${key}')`);
  for (const uid of [U1, U_MANAGER, U_ACCT]) {
    assert.equal((await correction(uid, `c-${uid}`)).code, 0, `${uid} may post a correction`);
  }
  assert.notEqual((await correction(U_FRONT, "c-fo")).code, 0, "front office cannot post an accounting correction");
  // Correction requires a reason.
  const noReason = await asUserExpectFail(U_ACCT, `select public.create_folio_correction('${HA}','${rid}',null,'discount',300,'Adj',null,null,null,null,'','need-reason')`);
  assert.notEqual(noReason.code, 0, "correction requires a reason");

  // Folio-lock: lock via the RPC, then a charge is rejected.
  asUser(U_ACCT, `select public.set_reservation_folio_lock('${HA}','${rid}',true)`);
  const locked = await charge(U_FRONT, "locked-key");
  assert.notEqual(locked.code, 0, "charge on a locked folio is rejected");
  assert.match(locked.err, /folio_locked/, "typed folio_locked error");

  // Cross-hotel reservation is invalid.
  const cross = await asUserExpectFail(U1, `select public.create_folio_charge('${HA}','${RB201}','x',1,100,0,null,null,null,null,null,null,null,'xkey-0001')`);
  assert.notEqual(cross.code, 0, "cross-hotel/unknown reservation rejected");
});

run("financial: invoice issue + credit note ONLY through the RPC (direct fiscal writes blocked)", async () => {
  applyHarness();
  seedRoleMembers();
  // issue_invoice freezes a seller snapshot — hotel A needs legal identity fields.
  psql(`update public.hotels set legal_name='A GmbH', legal_address='Main 1', address_city='Wien', address_zip='1010', country='AT' where id='${HA}';`);
  const rid = createAs(U1, R101, "2046-01-01", "2046-01-03");
  const draft = () => {
    const inv = lastLine(asUser(U1, `insert into public.invoices (hotel_id,reservation_id,type,status,currency,bill_to_name) values ('${HA}','${rid}','invoice','draft','EUR','X') returning id`));
    asUser(U1, `insert into public.invoice_items (invoice_id,hotel_id,description,kind,quantity,unit_price_gross_cents,tax_rate_percent,line_gross_cents,sort_order) values ('${inv}','${HA}','Room','accommodation',1,10000,0,10000,0)`);
    return inv;
  };

  // Direct draft→issued update is blocked for EVERY role incl. accounting.
  for (const uid of [U1, U_MANAGER, U_ACCT]) {
    const inv = draft();
    const res = await asUserExpectFail(uid, `update public.invoices set status='issued', invoice_number='9999', issued_at=now() where id='${inv}'`);
    assert.notEqual(res.code, 0, `${uid} cannot forge an issue via direct update`);
    assert.match(res.err, /invoice_issue_rpc_required|invoice_fiscal_field_forbidden/, `${uid} typed fiscal error`);
    assert.equal(psql(`select status from public.invoices where id='${inv}';`).trim(), "draft", "invoice stays draft");
  }
  // Direct credit-note INSERT is blocked for every role (incl. accounting).
  const issuedInv = draft();
  asUser(U_ACCT, `select public.issue_invoice('${issuedInv}','issue-key')`);
  assert.equal(psql(`select status from public.invoices where id='${issuedInv}';`).trim(), "issued", "accounting issues via the RPC");
  const directCredit = await asUserExpectFail(U_ACCT, `insert into public.invoices (hotel_id,reservation_id,type,cancels_invoice_id,status,currency,bill_to_name) values ('${HA}','${rid}','credit_note','${issuedInv}','issued','EUR','X')`);
  assert.notEqual(directCredit.code, 0, "direct credit-note insert blocked");
  assert.match(directCredit.err, /credit_note_rpc_required/, "typed credit-note error");

  // Issue RPC: front office denied; accounting allowed (already shown).
  const foInv = draft();
  const foIssue = await asUserExpectFail(U_FRONT, `select public.issue_invoice('${foInv}','fo-issue')`);
  assert.notEqual(foIssue.code, 0, "front office cannot issue");
  assert.equal(psql(`select status from public.invoices where id='${foInv}';`).trim(), "draft");

  // Credit-note RPC works for accounting; one credit note per original.
  asUser(U_ACCT, `select public.create_credit_note('${issuedInv}','credit-key')`);
  assert.equal(psql(`select count(*) from public.invoices where type='credit_note' and cancels_invoice_id='${issuedInv}';`).trim(), "1", "credit note created via the RPC");
  assert.equal(psql(`select status from public.invoices where id='${issuedInv}';`).trim(), "cancelled", "original cancelled inside the credit transaction");
});

run("financial: direct payment INSERT denied for every role; payment RPC role matrix", async () => {
  applyHarness();
  seedRoleMembers();
  const rid = createAs(U1, R101, "2047-01-01", "2047-01-03");

  // Direct payments INSERT is denied for EVERY authenticated role (no policy).
  for (const uid of [U1, U_MANAGER, U_FRONT, U_ACCT, U_HOUSE, U_STAFF]) {
    const before = psql(`select count(*) from public.payments where reservation_id='${rid}';`).trim();
    await asUserExpectFail(uid, `insert into public.payments (hotel_id,reservation_id,type,method,amount_cents,currency,idempotency_key,request_fingerprint) values ('${HA}','${rid}','charge','cash',100,'EUR','d-${uid}','fp')`);
    assert.equal(psql(`select count(*) from public.payments where reservation_id='${rid}';`).trim(), before, `direct payment insert by ${uid} adds no row`);
  }
  // Charge RPC: owner/manager/front_office/accounting succeed.
  for (const uid of [U1, U_MANAGER, U_FRONT, U_ACCT]) {
    assert.equal((await asUserExpectFail(uid, `select public.create_pms_payment('${HA}','${rid}',null,'charge','cash',100,'','','pc-${uid}')`)).code, 0, `${uid} may take a payment`);
  }
  // Charge RPC: housekeeping/staff denied.
  for (const uid of [U_HOUSE, U_STAFF]) {
    const res = await asUserExpectFail(uid, `select public.create_pms_payment('${HA}','${rid}',null,'charge','cash',100,'','','ph-${uid}')`);
    assert.notEqual(res.code, 0, `${uid} cannot take a payment`);
    assert.match(res.err, /financial_transaction_forbidden|payment_forbidden/, `${uid} denied`);
  }
  // Refund RPC: accounting allowed; front office denied.
  assert.equal((await asUserExpectFail(U_ACCT, `select public.create_pms_payment('${HA}','${rid}',null,'refund','cash',50,'','','rf-acct')`)).code, 0, "accounting may refund");
  const foRefund = await asUserExpectFail(U_FRONT, `select public.create_pms_payment('${HA}','${rid}',null,'refund','cash',50,'','','rf-fo')`);
  assert.notEqual(foRefund.code, 0, "front office cannot refund");
  assert.match(foRefund.err, /financial_transaction_forbidden/, "typed refund-denied error");
});

run("financial: capability exact-object checks + anti-downgrade trigger", () => {
  applyHarness();
  // Exact-object helpers all pass on a fully-migrated DB.
  for (const helper of [
    "front_office_has_checkout_v2_objects",
    "front_office_has_invoice_reconciliation_v2_objects",
    "front_office_has_role_authorization_v3_objects",
    "front_office_has_financial_transaction_objects",
  ]) {
    assert.equal(psql(`select public.${helper}();`).trim(), "t", `${helper} → true on a migrated DB`);
  }
  // Removing a required object flips availability closed (runtime == registration).
  psql(`drop trigger enforce_folio_authz on public.folio_entries;`);
  assert.equal(psql(`select public.front_office_has_role_authorization_v3_objects();`).trim(), "f", "missing trigger → unavailable");
  assert.equal(psql(`select (public.front_office_capabilities()->'roleAuthorization'->>'available');`).trim(), "false", "runtime available flips to false");

  // Anti-downgrade trigger: a lower version UPDATE is rejected; equal/higher allowed.
  applyHarness();
  const setVer = (v: number) => spawnSync("psql", ["-v", "ON_ERROR_STOP=1", "-qAt", URL as string, "-c",
    `update public.application_capabilities set capability_version=${v} where capability_key='financial_transaction_hardening';`], { encoding: "utf8" });
  assert.notEqual(setVer(0).status, 0, "version 4 → 0 downgrade rejected");
  assert.match(setVer(0).stderr, /capability_version_downgrade/, "typed downgrade error");
  assert.equal(setVer(4).status, 0, "version 4 → 4 (equal) allowed");
  assert.equal(setVer(6).status, 0, "version 4 → 6 (upgrade) allowed");
  assert.notEqual(setVer(3).status, 0, "version 6 → 3 downgrade rejected");
});

run("financial: authz manifest is TABLE-backed and matches the TypeScript matrix", async () => {
  applyHarness();
  // The manifest now reads front_office_permission_roles (single SQL source).
  const rows = Number(psql(`select count(*) from public.front_office_permission_roles;`).trim());
  assert.ok(rows > 0, "permission-roles table is populated");
  const manifest = JSON.parse(psql(`select public.front_office_authz_manifest();`).trim()) as Record<string, string[]>;
  // Every manifest permission equals the TS matrix, and every table row is reflected.
  for (const [permission, roles] of Object.entries(manifest)) {
    const tsRoles = [...rolesWithPermission(permission as HotelPermission)].sort();
    assert.deepEqual([...roles].sort(), tsRoles, `table-backed manifest role set for ${permission} must equal the TS matrix`);
  }
  // Behavioural spot-checks proving the actual RPC/trigger enforcement matches
  // the manifest for the sensitive financial permissions.
  seedRoleMembers();
  const rid = createAs(U1, R101, "2048-01-01", "2048-01-03");
  // folio.add_charge = o/m/fo/accounting (front office allowed, staff denied).
  const foCharge = await asUserExpectFail(U_FRONT, `select public.create_folio_charge('${HA}','${rid}','b',1,100,0,null,null,null,null,null,null,null,'beh-fo-01')`);
  assert.equal(foCharge.code, 0, "fo may charge (matrix)");
  const stCharge = await asUserExpectFail(U_STAFF, `select public.create_folio_charge('${HA}','${rid}','b',1,100,0,null,null,null,null,null,null,null,'beh-st-01')`);
  assert.notEqual(stCharge.code, 0, "staff denied charge (matrix)");
});

// ── financial IDEMPOTENCY corrections (round 4) ──────────────────────────────

const FINANCIAL2_SQL = path.join(MIGRATIONS, "20260721180000_front_office_financial_idempotency_corrections.sql");
const jparse = (s: string) => JSON.parse(lastLine(s)) as Record<string, unknown>;

run("idempotency: manual folio charge — payload-bound replay & conflict, concurrency", async () => {
  applyHarness();
  seedRoleMembers();
  const rid = createAs(U1, R101, "2060-01-01", "2060-01-03");
  const rid2 = createAs(U1, R102, "2060-02-01", "2060-02-03");
  const key = "manual-key-0001";
  const chargeSql = (amount: number, k: string, res = rid) =>
    `select public.create_folio_charge('${HA}','${res}','Test',1,${amount},0,null,null,null,null,null,null,null,'${k}')`;

  const r1 = jparse(asUser(U_FRONT, chargeSql(1000, key)));
  const before = psql(`select count(*) from public.folio_entries where reservation_id='${rid}';`).trim();
  const r2 = jparse(asUser(U_FRONT, chargeSql(1000, key)));
  assert.equal(r2.idempotent_replay, true, "identical payload → replay");
  assert.equal(r1.folio_entry_id, r2.folio_entry_id, "same original entry id");
  assert.equal(psql(`select count(*) from public.folio_entries where reservation_id='${rid}';`).trim(), before, "no second row");

  const cAmount = await asUserExpectFail(U_FRONT, chargeSql(2000, key));
  assert.match(cAmount.err, /folio_idempotency_conflict/, "same key + different amount → conflict");
  const cRes = await asUserExpectFail(U_FRONT, chargeSql(1000, key, rid2));
  assert.match(cRes.err, /folio_idempotency_conflict/, "same key + different reservation → conflict");
  assert.equal(psql(`select count(*) from public.folio_entries where reservation_id='${rid2}';`).trim(), "0", "conflicting call wrote nothing to the other reservation");

  // Missing key → rejected.
  const noKey = await asUserExpectFail(U_FRONT, `select public.create_folio_charge('${HA}','${rid}','x',1,100,0,null,null,null,null,null,null,null,'')`);
  assert.match(noKey.err, /folio_idempotency_key_required/, "blank key rejected");

  // Two concurrent identical requests → exactly one financial movement.
  const k3 = "manual-conc-0001";
  const [a, b] = await Promise.all([
    asUserExpectFail(U_FRONT, chargeSql(700, k3)),
    asUserExpectFail(U_FRONT, chargeSql(700, k3)),
  ]);
  assert.ok(a.code === 0 && b.code === 0, "both concurrent callers get a valid result");
  assert.equal(psql(`select count(*) from public.folio_entries where reservation_id='${rid}' and external_ref='charge:${k3}';`).trim(), "1", "concurrent identical → exactly one entry");
});

run("idempotency: product charge is retry-safe with a NULL external_ref", async () => {
  applyHarness();
  seedRoleMembers();
  const rid = createAs(U1, R101, "2064-01-01", "2064-01-03");
  psql(`insert into public.products (id,hotel_id,code,name,price_gross_cents,is_active) values ('c1000000-0000-0000-0000-0000000000a1','${HA}','SPA','Spa',5000,true),('c1000000-0000-0000-0000-0000000000a2','${HA}','BAR','Bar',3000,true) on conflict do nothing;`);
  const P1 = "c1000000-0000-0000-0000-0000000000a1";
  const P2 = "c1000000-0000-0000-0000-0000000000a2";
  const pcSql = (product: string, qty: number, k: string) =>
    `select public.create_product_folio_charge('${HA}','${rid}','${product}',${qty},null,null,null,null,'${k}')`;
  // external_ref is null throughout; the operation KEY is the replay identity.
  const r1 = jparse(asUser(U_FRONT, pcSql(P1, 1, "prod-key-0001")));
  const before = psql(`select count(*) from public.folio_entries where reservation_id='${rid}';`).trim();
  const r2 = jparse(asUser(U_FRONT, pcSql(P1, 1, "prod-key-0001")));
  assert.equal(r2.idempotent_replay, true, "null external_ref still replays by key");
  assert.equal(r1.folio_entry_id, r2.folio_entry_id, "same entry");
  assert.equal(psql(`select count(*) from public.folio_entries where reservation_id='${rid}';`).trim(), before, "one row only");
  // different product / quantity, same key → conflict
  assert.match((await asUserExpectFail(U_FRONT, pcSql(P2, 1, "prod-key-0001"))).err, /folio_idempotency_conflict/, "different product → conflict");
  assert.match((await asUserExpectFail(U_FRONT, pcSql(P1, 2, "prod-key-0001"))).err, /folio_idempotency_conflict/, "different quantity → conflict");
  // price is server-derived (5000), not client-supplied
  assert.equal(psql(`select amount_cents from public.folio_entries where id='${r1.folio_entry_id}';`).trim(), "5000", "amount derived from the product");
});

run("idempotency: POS product batch — dedupe, canonical normalization, replay/conflict", async () => {
  applyHarness();
  seedRoleMembers();
  const rid = createAs(U1, R101, "2065-01-01", "2065-01-03");
  psql(`insert into public.products (id,hotel_id,code,name,price_gross_cents,is_active) values ('c2000000-0000-0000-0000-0000000000b1','${HA}','A','A',1000,true),('c2000000-0000-0000-0000-0000000000b2','${HA}','B','B',2000,true) on conflict do nothing;`);
  const P1 = "c2000000-0000-0000-0000-0000000000b1";
  const P2 = "c2000000-0000-0000-0000-0000000000b2";
  const ref = "pos-batch-0001";
  const batchSql = (items: string, k: string) =>
    `select public.post_pos_product_charges('${HA}','${rid}','${items}'::jsonb,'pos','${k}',null)`;
  // duplicate product ids are consolidated deterministically (P1 x2 → one line, qty 2)
  const items1 = `[{"product_id":"${P1}","quantity":1},{"product_id":"${P1}","quantity":1},{"product_id":"${P2}","quantity":1}]`;
  const r1 = jparse(asUser(U_FRONT, batchSql(items1, ref)));
  assert.equal(r1.posted, 2, "two canonical lines (P1 consolidated)");
  const before = psql(`select count(*) from public.folio_entries where reservation_id='${rid}';`).trim();
  // reordering the same logical lines → SAME fingerprint → replay (no false conflict)
  const items2 = `[{"product_id":"${P2}","quantity":1},{"product_id":"${P1}","quantity":2}]`;
  const r2 = jparse(asUser(U_FRONT, batchSql(items2, ref)));
  assert.equal(r2.idempotent_replay, true, "reordered/equivalent batch → replay");
  assert.equal(psql(`select count(*) from public.folio_entries where reservation_id='${rid}';`).trim(), before, "no duplicate lines");
  // different lines, same ref → conflict
  const items3 = `[{"product_id":"${P1}","quantity":5}]`;
  assert.match((await asUserExpectFail(U_FRONT, batchSql(items3, ref))).err, /folio_idempotency_conflict/, "different lines → conflict");
  // a failed batch (unknown product) leaves no registry row and no folio rows
  const badRef = "pos-batch-bad-01";
  await asUserExpectFail(U_FRONT, batchSql(`[{"product_id":"99999999-0000-0000-0000-000000000000","quantity":1}]`, badRef));
  assert.equal(psql(`select count(*) from public.financial_txn_idempotency where idempotency_key='${badRef}';`).trim(), "0", "failed batch consumed no idempotency row");
});

run("idempotency: POS room settlement — retry no double-post, no reservation redirect", async () => {
  applyHarness();
  seedRoleMembers();
  const rid = createAs(U1, R101, "2066-01-01", "2066-01-03");
  const rid2 = createAs(U1, R102, "2066-02-01", "2066-02-03");
  // outlet + open check + one priced item (trusted backend inserts).
  const outlet = "d0000000-0000-0000-0000-0000000000f1";
  const check = "d0000000-0000-0000-0000-0000000000c1";
  psql(
    // Fixture writes must carry the seeded owner through the POS guards.
    `select set_config('request.jwt.claim.sub','${U1}',true);` +
    `insert into public.pos_outlets (id,hotel_id,code,name) values ('${outlet}','${HA}','BAR1','Bar') on conflict do nothing;` +
    `insert into public.pos_checks (id,hotel_id,outlet_id,status) values ('${check}','${HA}','${outlet}','open') on conflict do nothing;` +
    `insert into public.pos_check_items (hotel_id,check_id,description,quantity,unit_price_gross_cents,line_gross_cents) values ('${HA}','${check}','Beer',2,500,1000);`,
  );
  const r1 = jparse(asUser(U_FRONT, `select public.settle_pos_check_room_charge('${HA}','${check}','${rid}')`));
  assert.equal(r1.posted, 1, "one folio line posted");
  const before = psql(`select count(*) from public.folio_entries where source='pos' and external_ref='${check}';`).trim();
  const r2 = jparse(asUser(U_FRONT, `select public.settle_pos_check_room_charge('${HA}','${check}','${rid}')`));
  assert.equal(r2.idempotent_replay, true, "re-settling the same check replays");
  assert.equal(psql(`select count(*) from public.folio_entries where source='pos' and external_ref='${check}';`).trim(), before, "no double-post");
  // cannot redirect the same check to a different reservation on replay
  assert.match((await asUserExpectFail(U_FRONT, `select public.settle_pos_check_room_charge('${HA}','${check}','${rid2}')`)).err, /folio_idempotency_conflict/, "cannot redirect to another reservation");
});

run("idempotency: folio correction requires a reason + payload-bound replay", async () => {
  applyHarness();
  seedRoleMembers();
  const rid = createAs(U1, R101, "2067-01-01", "2067-01-03");
  const corrSql = (k: string, reason: string, amount = 300) =>
    `select public.create_folio_correction('${HA}','${rid}',null,'discount',${amount},'Adj',null,null,null,null,'${reason}','${k}')`;
  assert.match((await asUserExpectFail(U_ACCT, corrSql("corr-key-0001", ""))).err, /folio_correction_reason_required/, "blank reason rejected");
  assert.match((await asUserExpectFail(U_ACCT, corrSql("corr-key-0002", "   "))).err, /folio_correction_reason_required/, "whitespace-only reason rejected");
  const ok = jparse(asUser(U_ACCT, corrSql("corr-key-0003", "  Guest goodwill  ")));
  assert.ok(psql(`select audit_note from public.folio_entries where id='${ok.folio_entry_id}';`).includes("Guest goodwill"), "reason persisted, trimmed, in the audit note");
  const rep = jparse(asUser(U_ACCT, corrSql("corr-key-0003", "  Guest goodwill  ")));
  assert.equal(rep.idempotent_replay, true, "same correction replays");
  assert.match((await asUserExpectFail(U_ACCT, corrSql("corr-key-0003", "Guest goodwill", 500))).err, /folio_idempotency_conflict/, "different amount → conflict");
});

run("idempotency: target guest must belong to the reservation (same-hotel is not enough)", async () => {
  applyHarness();
  seedRoleMembers();
  const rid = createAs(U1, R101, "2068-01-01", "2068-01-03"); // primary = GA1
  const chargeGuest = (guest: string | null, k: string) =>
    asUserExpectFail(U_FRONT, `select public.create_folio_charge('${HA}','${rid}','G',1,100,0,null,null,null,null,null,${guest ? `'${guest}'` : "null"},null,'${k}')`);
  assert.equal((await chargeGuest(GA1, "guest-prim-0001")).code, 0, "primary guest accepted");
  const other = await chargeGuest(GA2, "guest-other-0001");
  assert.notEqual(other.code, 0, "same-hotel guest of ANOTHER reservation rejected");
  assert.match(other.err, /folio_target_guest_invalid/, "typed guest error");
  assert.notEqual((await chargeGuest(GB1, "guest-cross-0001")).code, 0, "cross-hotel guest rejected");
  assert.equal((await chargeGuest(null, "guest-null-0001")).code, 0, "null target guest accepted");
  // once GA2 is legitimately linked to the reservation → accepted
  psql(`insert into public.reservation_guests (hotel_id,reservation_id,guest_id) values ('${HA}','${rid}','${GA2}') on conflict do nothing;`);
  assert.equal((await chargeGuest(GA2, "guest-add-0001")).code, 0, "linked additional guest accepted");
});

run("idempotency: registry protection, per-hotel key isolation, capability v2 + anti-downgrade", async () => {
  applyHarness();
  seedRoleMembers();
  // Direct registry write denied for every authenticated role.
  for (const uid of [U1, U_MANAGER, U_FRONT, U_ACCT, U_HOUSE, U_STAFF]) {
    const res = await asUserExpectFail(uid, `insert into public.financial_txn_idempotency (hotel_id,operation_type,idempotency_key,request_fingerprint) values ('${HA}','x','directkey01','fp')`);
    assert.notEqual(res.code, 0, `${uid} cannot write the registry directly`);
    assert.equal(psql(`select count(*) from public.financial_txn_idempotency where idempotency_key='directkey01';`).trim(), "0", "no registry row created");
  }
  // Same op+key in two different hotels does not collide (charge in A then a
  // trusted-backend registry row for hotel B with the same key succeeds).
  const rid = createAs(U1, R101, "2069-01-01", "2069-01-03");
  asUser(U_FRONT, `select public.create_folio_charge('${HA}','${rid}','X',1,100,0,null,null,null,null,null,null,null,'shared-key-01')`);
  psql(`insert into public.financial_txn_idempotency (hotel_id,operation_type,idempotency_key,request_fingerprint,status) values ('bbbbbbbb-0000-0000-0000-00000000000b','folio_charge','shared-key-01','fp','completed');`);
  assert.equal(psql(`select count(*) from public.financial_txn_idempotency where operation_type='folio_charge' and idempotency_key='shared-key-01';`).trim(), "2", "same op+key isolated per hotel");
  // Duplicate identity is impossible even for a trusted backend (unique index).
  const dup = spawnSync("psql", ["-v", "ON_ERROR_STOP=1", "-qAt", URL as string, "-c",
    `insert into public.financial_txn_idempotency (hotel_id,operation_type,idempotency_key,request_fingerprint) values ('bbbbbbbb-0000-0000-0000-00000000000b','folio_charge','shared-key-01','fp2');`], { encoding: "utf8" });
  assert.notEqual(dup.status, 0, "duplicate (hotel,op,key) rejected by the unique index");

  // Capability v3 + anti-downgrade.
  assert.equal(psql(`select (public.front_office_capabilities()->'financialTransactions'->>'version');`).trim(), "4", "financialTransactions reports v4");
  assert.equal(psql(`select (public.front_office_capabilities()->'financialTransactions'->>'available');`).trim(), "true", "available when v3 objects exist");
  const down = spawnSync("psql", ["-v", "ON_ERROR_STOP=1", "-qAt", URL as string, "-c",
    `update public.application_capabilities set capability_version=1 where capability_key='financial_transaction_hardening';`], { encoding: "utf8" });
  assert.notEqual(down.status, 0, "v4 → v1 downgrade rejected");
  assert.match(down.stderr, /capability_version_downgrade/, "typed downgrade error");
  // Dropping a required v2 object flips availability closed.
  psql(`drop table public.financial_txn_idempotency cascade;`);
  assert.equal(psql(`select (public.front_office_capabilities()->'financialTransactions'->>'available');`).trim(), "false", "missing registry → unavailable");
});

run("idempotency migration: prerequisite fail-fast + idempotent re-run", () => {
  // (a) missing prerequisite: apply through 202607170008 only, then the new
  // migration must abort before creating any object.
  psql("drop schema if exists public cascade; create schema public; drop schema if exists auth cascade;");
  psqlFile(path.join(HARNESS, "bootstrap.sql"));
  for (const f of readdirSync(MIGRATIONS).filter((n) => n.endsWith(".sql")).sort()) {
    psqlFile(path.join(MIGRATIONS, f));
    if (f === "202607170008_invoice_folio_reconciliation.sql") break;
  }
  const missing = spawnSync("psql", ["-v", "ON_ERROR_STOP=1", "-q", URL as string, "-f", FINANCIAL2_SQL], { encoding: "utf8" });
  assert.notEqual(missing.status, 0, "aborts without prerequisites");
  assert.match(missing.stderr, /migration_prerequisite_missing/, "typed prerequisite error");
  assert.equal(psql(`select count(*) from pg_tables where tablename='financial_txn_idempotency';`).trim(), "0", "no partial object leak");

  // (b) idempotent re-run on a fully-migrated DB.
  applyHarness();
  const countObjects = () => psql(`select
    (select count(*) from pg_tables where tablename='financial_txn_idempotency')
    + (select count(*) from pg_proc where proname in ('pms_txn_idem_claim','pms_txn_idem_complete','pms_guest_in_reservation','pms_valid_idem_token'))
    + (select count(*) from pg_trigger where tgname='enforce_financial_idempotency_guard' and not tgisinternal)
    + (select count(*) from pg_constraint where conname='financial_txn_idempotency_identity');`).trim();
  const o0 = countObjects();
  const rows0 = psql(`select count(*) from public.application_capabilities;`).trim();
  psqlFile(FINANCIAL2_SQL);
  assert.equal(countObjects(), o0, "no duplicate table/functions/trigger/constraint after re-run");
  assert.equal(psql(`select count(*) from public.application_capabilities;`).trim(), rows0, "no duplicate capability rows");
  assert.equal(psql(`select capability_version from public.application_capabilities where capability_key='financial_transaction_hardening';`).trim(), "4", "re-running the v2 migration never downgrades the v4 capability");
});

// ── POS + correction INTEGRITY (round 5) ─────────────────────────────────────

const POS_CORRECTION_SQL = path.join(MIGRATIONS, "20260721190000_front_office_pos_and_correction_integrity.sql");

// Two active products in hotel A for the POS batch tests.
const PP1 = "c3000000-0000-0000-0000-0000000000d1";
const PP2 = "c3000000-0000-0000-0000-0000000000d2";
function seedPosProducts() {
  psql(`insert into public.products (id,hotel_id,code,name,price_gross_cents,is_active) values ('${PP1}','${HA}','PA','PA',1000,true),('${PP2}','${HA}','PB','PB',2000,true) on conflict do nothing;`);
}

run("pos integrity: negative/zero/malformed quantities rejected and the WHOLE batch rolls back", async () => {
  applyHarness();
  seedRoleMembers();
  seedPosProducts();
  const rid = createAs(U1, R101, "2080-01-01", "2080-01-03");
  const batch = (items: string, k: string) =>
    asUserExpectFail(U_FRONT, `select public.post_pos_product_charges('${HA}','${rid}','${items}'::jsonb,'pos','${k}',null)`);

  // Each malformed quantity is rejected with the typed quantity error.
  for (const [q, key] of [["-1", "posq-neg-0001"], ["0", "posq-zero-001"], [`"-1"`, "posq-sneg-001"], [`"abc"`, "posq-abc-0001"], ["200000", "posq-exc-0001"]] as const) {
    const res = await batch(`[{"product_id":"${PP1}","quantity":${q}}]`, key);
    assert.match(res.err, /pos_quantity_invalid/, `quantity ${q} → pos_quantity_invalid`);
  }
  // A negative quantity can never post a credit — no folio row exists.
  assert.equal(psql(`select count(*) from public.folio_entries where reservation_id='${rid}';`).trim(), "0", "no folio movement from any rejected batch");

  // A single bad line aborts the ENTIRE batch — the sibling valid line is not posted.
  const mixed = await batch(`[{"product_id":"${PP1}","quantity":2},{"product_id":"${PP2}","quantity":-3}]`, "posq-mixed-01");
  assert.match(mixed.err, /pos_quantity_invalid/, "one bad line rejects the batch");
  assert.equal(psql(`select count(*) from public.folio_entries where reservation_id='${rid}';`).trim(), "0", "no partial batch: the good line rolled back too");
  assert.equal(psql(`select count(*) from public.financial_txn_idempotency where idempotency_key='posq-mixed-01';`).trim(), "0", "the rejected batch consumed no idempotency row");

  // A missing/absent quantity defaults to 1 (contract default); a valid line posts.
  const ok = jparse(asUser(U_FRONT, `select public.post_pos_product_charges('${HA}','${rid}','[{"product_id":"${PP1}"}]'::jsonb,'pos','posq-def-0001',null)`));
  assert.equal(ok.posted, 1, "absent quantity defaults to 1 and posts");
  assert.equal(psql(`select amount_cents from public.folio_entries where reservation_id='${rid}' and source='pos';`).trim(), "1000", "amount is unit price × 1");
});

run("pos integrity: unknown/inactive product and malformed product_id rejected as pos_item_invalid", async () => {
  applyHarness();
  seedRoleMembers();
  seedPosProducts();
  psql(`insert into public.products (id,hotel_id,code,name,price_gross_cents,is_active) values ('c3000000-0000-0000-0000-0000000000d9','${HA}','PX','PX',500,false) on conflict do nothing;`);
  const inactive = "c3000000-0000-0000-0000-0000000000d9";
  const rid = createAs(U1, R101, "2081-01-01", "2081-01-03");
  const batch = (items: string, k: string) =>
    asUserExpectFail(U_FRONT, `select public.post_pos_product_charges('${HA}','${rid}','${items}'::jsonb,'pos','${k}',null)`);

  assert.match((await batch(`[{"quantity":1}]`, "posi-miss-001")).err, /pos_item_invalid/, "missing product_id → pos_item_invalid");
  assert.match((await batch(`[{"product_id":"not-a-uuid","quantity":1}]`, "posi-bad-0001")).err, /pos_item_invalid/, "malformed product_id → pos_item_invalid");
  assert.match((await batch(`[{"product_id":"99999999-0000-0000-0000-000000000000","quantity":1}]`, "posi-unk-0001")).err, /pos_item_invalid/, "unknown product → pos_item_invalid");
  assert.match((await batch(`[{"product_id":"${inactive}","quantity":1}]`, "posi-inact-01")).err, /pos_item_invalid/, "inactive product → pos_item_invalid");
  // A hotel-B product cannot be charged to a hotel-A reservation.
  psql(`insert into public.products (id,hotel_id,code,name,price_gross_cents,is_active) values ('c3000000-0000-0000-0000-0000000000e1','bbbbbbbb-0000-0000-0000-00000000000b','PBH','PBH',700,true) on conflict do nothing;`);
  assert.match((await batch(`[{"product_id":"c3000000-0000-0000-0000-0000000000e1","quantity":1}]`, "posi-cross-01")).err, /pos_item_invalid/, "cross-hotel product → pos_item_invalid");
  assert.equal(psql(`select count(*) from public.folio_entries where reservation_id='${rid}';`).trim(), "0", "nothing posted from any rejected batch");
});

run("transfer: two linked legs net to zero, replay is idempotent, role-gated to o/m/accounting", async () => {
  applyHarness();
  seedRoleMembers();
  const rid = createAs(U1, R101, "2082-01-01", "2082-01-03");
  const src = jparse(asUser(U_ACCT, `select public.create_folio_charge('${HA}','${rid}','SrcCharge',1,10000,0,null,null,null,null,'main',null,null,'xfer-src-0001')`)).folio_entry_id as string;
  const xfer = (amount: number, from: string, to: string, k: string, uid = U_ACCT) =>
    asUserExpectFail(uid, `select public.transfer_folio_amount('${HA}','${rid}','${src}',${amount},'${from}','${to}',null,null,'move to ${to}','${k}')`);

  // Roles: owner/manager/accounting succeed; front office/housekeeping/staff denied.
  for (const uid of [U1, U_MANAGER, U_ACCT]) {
    const res = jparse(asUser(uid, `select public.transfer_folio_amount('${HA}','${rid}','${src}',500,'main','win-${uid.slice(0,4)}',null,null,'window move','xfer-role-${uid.slice(0,4)}')`));
    assert.equal(res.created, true, `${uid} may transfer`);
    assert.equal(res.net_cents, 0, "each transfer nets to zero");
  }
  for (const uid of [U_FRONT, U_HOUSE, U_STAFF]) {
    const res = await xfer(500, "main", "window9", `xfer-deny-${uid.slice(0,4)}`, uid);
    assert.notEqual(res.code, 0, `${uid} cannot transfer`);
    assert.match(res.err, /financial_transaction_forbidden/, `${uid} typed denial`);
  }

  // A concrete transfer creates exactly two linked legs (−amount, +amount) sharing a group.
  const t = jparse(asUser(U_ACCT, `select public.transfer_folio_amount('${HA}','${rid}','${src}',4000,'main','balcony',null,null,'split','xfer-pair-0001')`));
  assert.equal(t.amount_cents, 4000, "amount echoed");
  const legs = psql(`select coalesce(sum(amount_cents),0) from public.folio_entries where transfer_group_id='${t.transfer_group_id}';`).trim();
  assert.equal(legs, "0", "the two legs of one transfer group net to exactly zero");
  assert.equal(psql(`select count(*) from public.folio_entries where transfer_group_id='${t.transfer_group_id}';`).trim(), "2", "exactly two linked entries");
  // Replay by the same key does not post again.
  const before = psql(`select count(*) from public.folio_entries where reservation_id='${rid}' and entry_type='transfer';`).trim();
  const rep = jparse(asUser(U_ACCT, `select public.transfer_folio_amount('${HA}','${rid}','${src}',4000,'main','balcony',null,null,'split','xfer-pair-0001')`));
  assert.equal(rep.idempotent_replay, true, "same key replays");
  assert.equal(psql(`select count(*) from public.folio_entries where reservation_id='${rid}' and entry_type='transfer';`).trim(), before, "replay posts no new legs");
});

run("transfer: same-target, over-transfer, cross-hotel/source and guest-in-reservation are all rejected", async () => {
  applyHarness();
  seedRoleMembers();
  const rid = createAs(U1, R101, "2083-01-01", "2083-01-03"); // primary guest GA1
  const rid2 = createAs(U1, R102, "2083-02-01", "2083-02-03");
  const src = jparse(asUser(U_ACCT, `select public.create_folio_charge('${HA}','${rid}','SrcCharge',1,6000,0,null,null,null,null,'main',null,null,'xfer2-src-001')`)).folio_entry_id as string;
  const xfer = (sql: string) => asUserExpectFail(U_ACCT, sql);

  // source == destination (same window, same guest) rejected.
  assert.match((await xfer(`select public.transfer_folio_amount('${HA}','${rid}','${src}',100,'main','main',null,null,'noop','xfer2-same-01')`)).err, /folio_transfer_same_target/, "same target rejected");
  // Move 5000, then attempt 2000 more (5000+2000 > 6000) → exceeds remaining.
  assert.equal(jparse(asUser(U_ACCT, `select public.transfer_folio_amount('${HA}','${rid}','${src}',5000,'main','window2',null,null,'part','xfer2-ok-0001')`)).created, true, "first transfer within remaining");
  assert.match((await xfer(`select public.transfer_folio_amount('${HA}','${rid}','${src}',2000,'main','window3',null,null,'over','xfer2-over-01')`)).err, /folio_transfer_exceeds_remaining/, "over-transfer rejected");
  // Unknown source entry rejected.
  assert.match((await xfer(`select public.transfer_folio_amount('${HA}','${rid}','99999999-0000-0000-0000-000000000000',100,'main','w',null,null,'bad source','xfer2-nosrc-1')`)).err, /folio_transfer_invalid/, "unknown source rejected");
  // Source belongs to a DIFFERENT reservation → rejected.
  assert.match((await xfer(`select public.transfer_folio_amount('${HA}','${rid2}','${src}',100,'main','w',null,null,'wrong res','xfer2-wrongres')`)).err, /folio_transfer_invalid/, "source of another reservation rejected");
  // A DESTINATION guest that is not part of the reservation cannot be a transfer
  // party (the source guest is anchored to the charge, so it is not caller-chosen).
  assert.match((await xfer(`select public.transfer_folio_amount('${HA}','${rid}','${src}',100,'main','w',null,'${GA2}','bad guest','xfer2-badguest')`)).err, /folio_transfer_invalid|folio_target_guest_invalid|not_same_hotel/, "destination guest not in reservation rejected");
});

run("correction: transfer/split are removed; only refund/discount are accepted", async () => {
  applyHarness();
  seedRoleMembers();
  const rid = createAs(U1, R101, "2084-01-01", "2084-01-03");
  const corr = (type: string, k: string) =>
    asUserExpectFail(U_ACCT, `select public.create_folio_correction('${HA}','${rid}',null,'${type}',500,'x',null,null,null,null,'valid reason','${k}')`);
  for (const type of ["transfer", "split"]) {
    assert.match((await corr(type, `corr-${type}-01`)).err, /folio_source_invalid/, `${type} rejected by the correction RPC`);
  }
  for (const type of ["refund", "discount"]) {
    assert.equal((await corr(type, `corr-${type}-ok`)).code, 0, `${type} accepted`);
  }
});

run("correction: a refund/discount cannot exceed the source's remaining correctable amount", async () => {
  applyHarness();
  seedRoleMembers();
  const rid = createAs(U1, R101, "2085-01-01", "2085-01-03");
  const src = jparse(asUser(U_ACCT, `select public.create_folio_charge('${HA}','${rid}','SrcCharge',1,10000,0,null,null,null,null,'main',null,null,'corrrem-src-1')`)).folio_entry_id as string;
  const refund = (amount: number, k: string) =>
    asUserExpectFail(U_ACCT, `select public.create_folio_correction('${HA}','${rid}','${src}','refund',${amount},'r',null,null,null,null,'guest goodwill','${k}')`);

  assert.equal((await refund(6000, "corrrem-a-0001")).code, 0, "first 6000 refund ok");
  // 6000 already refunded; another 6000 (=12000 > 10000) exceeds the remaining.
  assert.match((await refund(6000, "corrrem-b-0001")).err, /folio_correction_exceeds_remaining/, "over-refund rejected");
  // The remaining 4000 is still refundable.
  assert.equal((await refund(4000, "corrrem-c-0001")).code, 0, "remaining 4000 refund ok");
  // Now fully corrected — even 1 more cent is rejected.
  assert.match((await refund(1, "corrrem-d-0001")).err, /folio_correction_exceeds_remaining/, "nothing left to correct");

  // Concurrency: two DIFFERENT keys, each 6000, against a fresh 10000 charge →
  // the source row lock serializes them so exactly one commits.
  const rid2 = createAs(U1, R102, "2085-02-01", "2085-02-03");
  const src2 = jparse(asUser(U_ACCT, `select public.create_folio_charge('${HA}','${rid2}','Src2',1,10000,0,null,null,null,null,'main',null,null,'corrrem-src-2')`)).folio_entry_id as string;
  const conc = (k: string) => asUserExpectFail(U_ACCT, `select public.create_folio_correction('${HA}','${rid2}','${src2}','refund',6000,'r',null,null,null,null,'race refund','${k}')`);
  const [a, b] = await Promise.all([conc("corrrem-race-a"), conc("corrrem-race-b")]);
  const ok = [a, b].filter((r) => r.code === 0);
  const bad = [a, b].filter((r) => r.code !== 0);
  assert.equal(ok.length, 1, `exactly one concurrent refund commits (got ${ok.length})`);
  assert.match(bad[0].err, /folio_correction_exceeds_remaining|folio_idempotency_conflict/, "the loser is a controlled remaining/idempotency rejection");
  assert.equal(psql(`select coalesce(sum(-amount_cents),0) from public.folio_entries where source_entry_id='${src2}' and entry_type='refund';`).trim(), "6000", "only 6000 refunded in total");
});

run("guest helper: pms_guest_in_reservation is internal-only (authenticated/anon denied; RPC path still works)", async () => {
  applyHarness();
  seedRoleMembers();
  const rid = createAs(U1, R101, "2086-01-01", "2086-01-03");
  // A direct authenticated probe is denied at the function-privilege layer.
  const authed = await asUserExpectFail(U_FRONT, `select public.pms_guest_in_reservation('${HA}','${rid}','${GA1}')`);
  assert.notEqual(authed.code, 0, "authenticated cannot probe the helper");
  assert.match(authed.err, /permission denied for function pms_guest_in_reservation/, "function-level EXECUTE denial");
  // anon is likewise denied.
  const anon = await spawnPsql(`begin; set local role anon; select public.pms_guest_in_reservation('${HA}','${rid}','${GA1}'); rollback;`);
  assert.notEqual(anon.code, 0, "anon cannot probe the helper");
  // has_function_privilege confirms the grant matrix.
  assert.equal(psql(`select has_function_privilege('authenticated','public.pms_guest_in_reservation(uuid,uuid,uuid)','EXECUTE');`).trim(), "f", "authenticated lacks EXECUTE");
  assert.equal(psql(`select has_function_privilege('service_role','public.pms_guest_in_reservation(uuid,uuid,uuid)','EXECUTE');`).trim(), "t", "service_role retains EXECUTE");
  // The trusted folio RPC still validates the target guest internally (via ownership).
  const charge = jparse(asUser(U_FRONT, `select public.create_folio_charge('${HA}','${rid}','G',1,500,0,null,null,null,null,'main','${GA1}',null,'guesthelp-ok-1')`));
  assert.equal(charge.created, true, "the SECURITY DEFINER RPC reaches the helper via ownership");
});

run("pos/correction integrity: capability v3 gating (available flips closed when a v3 object is missing)", () => {
  applyHarness();
  // Fully migrated → v3 available.
  assert.equal(psql(`select public.front_office_has_financial_transaction_objects();`).trim(), "t", "v3 objects present → available");
  assert.equal(psql(`select (public.front_office_capabilities()->'financialTransactions'->>'version');`).trim(), "4", "reports v4");
  // Granting the internal guest helper back to authenticated flips availability closed.
  applyHarness();
  psql(`grant execute on function public.pms_guest_in_reservation(uuid,uuid,uuid) to authenticated;`);
  assert.equal(psql(`select (public.front_office_capabilities()->'financialTransactions'->>'available');`).trim(), "false", "guest helper reachable → not v3-ready");
  // Dropping the transfer RPC flips availability closed.
  applyHarness();
  psql(`drop function public.transfer_folio_amount(uuid, uuid, uuid, integer, text, text, uuid, uuid, text, text);`);
  assert.equal(psql(`select (public.front_office_capabilities()->'financialTransactions'->>'available');`).trim(), "false", "missing transfer RPC → not v3-ready");
  // Dropping the transfer-group column flips availability closed.
  applyHarness();
  psql(`alter table public.folio_entries drop column transfer_group_id;`);
  assert.equal(psql(`select (public.front_office_capabilities()->'financialTransactions'->>'available');`).trim(), "false", "missing transfer_group_id → not v3-ready");
});

run("pos/correction integrity migration: prerequisite fail-fast + idempotent re-run", () => {
  // (a) missing prerequisite: apply through 20260721170000 only (no v2 registry),
  //     then the v3 migration must abort before creating any object.
  psql("drop schema if exists public cascade; create schema public; drop schema if exists auth cascade;");
  psqlFile(path.join(HARNESS, "bootstrap.sql"));
  for (const f of readdirSync(MIGRATIONS).filter((n) => n.endsWith(".sql")).sort()) {
    psqlFile(path.join(MIGRATIONS, f));
    if (f === "20260721170000_front_office_financial_transaction_hardening.sql") break;
  }
  const missing = spawnSync("psql", ["-v", "ON_ERROR_STOP=1", "-q", URL as string, "-f", POS_CORRECTION_SQL], { encoding: "utf8" });
  assert.notEqual(missing.status, 0, "aborts without the v2 prerequisites");
  assert.match(missing.stderr, /migration_prerequisite_missing/, "typed prerequisite error");
  assert.equal(psql(`select count(*) from information_schema.columns where table_name='folio_entries' and column_name='transfer_group_id';`).trim(), "0", "no partial object leak (transfer_group_id absent)");

  // (b) idempotent re-run on a fully-migrated DB.
  applyHarness();
  const countObjects = () => psql(`select
    (select count(*) from pg_proc where proname='transfer_folio_amount')
    + (select count(*) from information_schema.columns where table_name='folio_entries' and column_name='transfer_group_id')
    + (select count(*) from pg_indexes where indexname='folio_entries_transfer_group_idx');`).trim();
  const o0 = countObjects();
  const rows0 = psql(`select count(*) from public.application_capabilities;`).trim();
  psqlFile(POS_CORRECTION_SQL);
  assert.equal(countObjects(), o0, "no duplicate function/column/index after re-run");
  assert.equal(psql(`select count(*) from public.application_capabilities;`).trim(), rows0, "no duplicate capability rows");
  assert.equal(psql(`select capability_version from public.application_capabilities where capability_key='financial_transaction_hardening';`).trim(), "4", "version stays 4 on re-run");
});

// ── shared folio SOURCE ALLOCATION (round 6) ─────────────────────────────────

const SOURCE_ALLOC_SQL = path.join(MIGRATIONS, "20260721200000_front_office_folio_source_allocation_integrity.sql");

// Post a charge as accounting and return its folio entry id.
function chargeAs(uid: string, rid: string, cents: number, key: string): string {
  return jparse(asUser(uid, `select public.create_folio_charge('${HA}','${rid}','Src',1,${cents},0,null,null,null,null,'main',null,null,'${key}')`)).folio_entry_id as string;
}

run("source allocation: refund and transfer draw from ONE shared pool (no over-allocation)", async () => {
  applyHarness();
  seedRoleMembers();
  const rid = createAs(U1, R101, "2100-01-01", "2100-01-03");

  // A) 100€ charge → 80€ refund, then a 30€ transfer must be rejected (80+30 > 100).
  const srcA = chargeAs(U_ACCT, rid, 10000, "salloc-A-src01");
  assert.equal((await asUserExpectFail(U_ACCT, `select public.create_folio_correction('${HA}','${rid}','${srcA}','refund',8000,'r',null,null,null,null,'refund 80','salloc-A-r80')`)).code, 0, "80€ refund ok");
  assert.match((await asUserExpectFail(U_ACCT, `select public.transfer_folio_amount('${HA}','${rid}','${srcA}',3000,'main','w2',null,null,'move 30','salloc-A-x30')`)).err, /folio_transfer_exceeds_remaining/, "transfer beyond the SHARED remaining is rejected");
  // exactly the remaining 20€ transfers.
  assert.equal(jparse(asUser(U_ACCT, `select public.transfer_folio_amount('${HA}','${rid}','${srcA}',2000,'main','w2',null,null,'move 20','salloc-A-x20')`)).net_cents, 0, "the remaining 20€ transfers (net zero)");
  // now fully allocated — even 1 cent more (either op) is rejected.
  assert.match((await asUserExpectFail(U_ACCT, `select public.create_folio_correction('${HA}','${rid}','${srcA}','discount',1,'r',null,null,null,null,'one more','salloc-A-d1')`)).err, /folio_correction_exceeds_remaining/, "nothing left to allocate");

  // B) fresh 100€ charge → 80€ transfer, then a 30€ refund must be rejected.
  const srcB = chargeAs(U_ACCT, rid, 10000, "salloc-B-src01");
  assert.equal(jparse(asUser(U_ACCT, `select public.transfer_folio_amount('${HA}','${rid}','${srcB}',8000,'main','w3',null,null,'move 80','salloc-B-x80')`)).net_cents, 0, "80€ transfer ok");
  assert.match((await asUserExpectFail(U_ACCT, `select public.create_folio_correction('${HA}','${rid}','${srcB}','refund',3000,'r',null,null,null,null,'refund 30','salloc-B-r30')`)).err, /folio_correction_exceeds_remaining/, "refund beyond the SHARED remaining is rejected");
  // the shared consumed amount is exactly the 80€ transfer-out leg (the +80 leg does not count).
  assert.equal(psql(`select public.pms_folio_source_consumed_cents('${HA}','${srcB}');`).trim(), "8000", "consumed counts the transfer-out leg once");

  // C) three DIFFERENT operation types share one pool: 40€ discount + 30€ refund +
  //    30€ transfer against a 100€ charge all succeed, and the next cent is rejected.
  const srcC = chargeAs(U_ACCT, rid, 10000, "salloc-C-src01");
  assert.equal((await asUserExpectFail(U_ACCT, `select public.create_folio_correction('${HA}','${rid}','${srcC}','discount',4000,'d',null,null,null,null,'discount 40','salloc-C-d40')`)).code, 0, "40€ discount ok");
  assert.equal((await asUserExpectFail(U_ACCT, `select public.create_folio_correction('${HA}','${rid}','${srcC}','refund',3000,'r',null,null,null,null,'refund 30','salloc-C-r30')`)).code, 0, "30€ refund ok");
  assert.equal(jparse(asUser(U_ACCT, `select public.transfer_folio_amount('${HA}','${rid}','${srcC}',3000,'main','w4',null,null,'move 30','salloc-C-x30')`)).net_cents, 0, "30€ transfer ok (pool exactly exhausted)");
  assert.equal(psql(`select public.pms_folio_source_consumed_cents('${HA}','${srcC}');`).trim(), "10000", "discount+refund+transfer consume the same 100€ pool");
  assert.match((await asUserExpectFail(U_ACCT, `select public.create_folio_correction('${HA}','${rid}','${srcC}','refund',1,'r',null,null,null,null,'one more','salloc-C-r1')`)).err, /folio_correction_exceeds_remaining/, "no allocatable amount remains after the three operations");
});

run("source allocation: only genuine CHARGE entries are eligible sources", async () => {
  applyHarness();
  seedRoleMembers();
  const rid = createAs(U1, R101, "2101-01-01", "2101-01-03");
  const src = chargeAs(U_ACCT, rid, 10000, "selig-src-0001");
  // make a transfer so a transfer-in (+) leg exists.
  jparse(asUser(U_ACCT, `select public.transfer_folio_amount('${HA}','${rid}','${src}',4000,'main','w2',null,null,'split','selig-x-0001')`));
  const inLeg = psql(`select id from public.folio_entries where source_entry_id='${src}' and entry_type='transfer' and amount_cents > 0 limit 1;`).trim();
  assert.match(inLeg, /^[0-9a-f-]{36}$/, "a positive transfer-in leg exists");
  // A transfer-in leg cannot be corrected... (DISTINGUISHABLE typed error).
  assert.match((await asUserExpectFail(U_ACCT, `select public.create_folio_correction('${HA}','${rid}','${inLeg}','refund',100,'r',null,null,null,null,'bad source','selig-corr-01')`)).err, /folio_source_not_allocatable/, "transfer-in leg rejected as a correction source");
  // ...nor be a transfer source.
  assert.match((await asUserExpectFail(U_ACCT, `select public.transfer_folio_amount('${HA}','${rid}','${inLeg}',100,'w2','w3',null,null,'bad src','selig-xfer-01')`)).err, /folio_source_not_allocatable/, "transfer-in leg rejected as a transfer source");
  // A refund (negative) entry is likewise not an eligible source.
  const refundId = jparse(asUser(U_ACCT, `select public.create_folio_correction('${HA}','${rid}','${src}','refund',1000,'r',null,null,null,null,'a refund','selig-ref-0001')`)).folio_entry_id as string;
  assert.match((await asUserExpectFail(U_ACCT, `select public.create_folio_correction('${HA}','${rid}','${refundId}','refund',100,'r',null,null,null,null,'refund a refund','selig-refref-1')`)).err, /folio_source_not_allocatable/, "a refund entry is not correctable");
  // A payment-type folio entry (seeded directly by the trusted backend) is not a
  // valid source either — only genuine charges are allocatable.
  const payId = psql(`insert into public.folio_entries (hotel_id,reservation_id,entry_type,description,amount_cents,source,posting_date) values ('${HA}','${rid}','payment','Cash',5000,'front_desk',current_date) returning id;`).trim();
  assert.match((await asUserExpectFail(U_ACCT, `select public.create_folio_correction('${HA}','${rid}','${payId}','refund',100,'r',null,null,null,null,'refund a payment','selig-pay-0001')`)).err, /folio_source_not_allocatable/, "a payment entry is not an allocatable source");
  // A genuine positive charge IS an eligible source.
  assert.equal((await asUserExpectFail(U_ACCT, `select public.create_folio_correction('${HA}','${rid}','${src}','refund',100,'r',null,null,null,null,'valid charge source','selig-good-0001')`)).code, 0, "a genuine charge is an allocatable source");
});

run("source allocation: transfer source window/guest are anchored to the original charge", async () => {
  applyHarness();
  seedRoleMembers();
  const rid = createAs(U1, R101, "2102-01-01", "2102-01-03"); // primary guest GA1
  // A charge posted to window 'balcony' for guest GA1.
  const src = jparse(asUser(U_ACCT, `select public.create_folio_charge('${HA}','${rid}','Src',1,10000,0,null,null,null,null,'balcony','${GA1}',null,'sanchor-src-01')`)).folio_entry_id as string;
  // Deriving from source: passing NULL from-window/guest uses the source's own.
  const ok = jparse(asUser(U_ACCT, `select public.transfer_folio_amount('${HA}','${rid}','${src}',2000,null,'main',null,null,'anchored','sanchor-ok-01')`));
  assert.equal(ok.net_cents, 0, "transfer with derived source side succeeds");
  const srcLegWin = psql(`select target_window from public.folio_entries where transfer_group_id='${ok.transfer_group_id}' and amount_cents < 0;`).trim();
  assert.equal(srcLegWin, "balcony", "source leg window is derived from the original charge");
  // A conflicting caller-supplied from_window is rejected (not silently overridden) —
  // a DISTINGUISHABLE typed error, not the generic folio_transfer_invalid.
  assert.match((await asUserExpectFail(U_ACCT, `select public.transfer_folio_amount('${HA}','${rid}','${src}',1000,'main','w2',null,null,'wrong win','sanchor-badwin')`)).err, /folio_transfer_source_mismatch/, "mismatching from_window rejected");
  // A conflicting caller-supplied from_guest is rejected.
  assert.match((await asUserExpectFail(U_ACCT, `select public.transfer_folio_amount('${HA}','${rid}','${src}',1000,'balcony','w2','${GA2}',null,'wrong guest','sanchor-badgst')`)).err, /folio_transfer_source_mismatch/, "mismatching from_guest rejected");
});

run("source allocation: concurrent correction + transfer on one source cannot exceed it", async () => {
  applyHarness();
  seedRoleMembers();
  const rid = createAs(U1, R101, "2103-01-01", "2103-01-03");
  const src = chargeAs(U_ACCT, rid, 10000, "sconc-src-0001");
  // Two different-key operations, each 6000, against the same 10000 source: the
  // shared row lock serializes them so their combined effect never exceeds 10000.
  const [a, b] = await Promise.all([
    asUserExpectFail(U_ACCT, `select public.create_folio_correction('${HA}','${rid}','${src}','refund',6000,'r',null,null,null,null,'race refund','sconc-ref-01')`),
    asUserExpectFail(U_ACCT, `select public.transfer_folio_amount('${HA}','${rid}','${src}',6000,'main','w2',null,null,'race transfer','sconc-xfer-01')`),
  ]);
  const ok = [a, b].filter((r) => r.code === 0);
  const bad = [a, b].filter((r) => r.code !== 0);
  assert.equal(ok.length, 1, `exactly one of the two 6000 allocations commits (got ${ok.length})`);
  assert.match(bad[0].err, /exceeds_remaining|folio_idempotency_conflict/, "the loser is a controlled remaining rejection");
  // Total allocated against the source is exactly 6000 (never 12000).
  assert.equal(psql(`select public.pms_folio_source_consumed_cents('${HA}','${src}');`).trim(), "6000", "shared consumed never exceeds the source");
});

run("source allocation: shared helper is internal-only + capability v4 gating", async () => {
  applyHarness();
  // v4 available on a fully-migrated DB.
  assert.equal(psql(`select public.front_office_has_financial_transaction_objects();`).trim(), "t", "v4 objects present → available");
  assert.equal(psql(`select (public.front_office_capabilities()->'financialTransactions'->>'version');`).trim(), "4", "reports v4");
  // The shared allocation helper is internal-only.
  assert.equal(psql(`select has_function_privilege('authenticated','public.pms_folio_source_consumed_cents(uuid,uuid)','EXECUTE');`).trim(), "f", "authenticated lacks EXECUTE on the shared helper");
  assert.equal(psql(`select has_function_privilege('service_role','public.pms_folio_source_consumed_cents(uuid,uuid)','EXECUTE');`).trim(), "t", "service_role retains EXECUTE");
  const authed = await asUserExpectFail(U_FRONT, `select public.pms_folio_source_consumed_cents('${HA}','00000000-0000-0000-0000-000000000000')`);
  assert.notEqual(authed.code, 0, "authenticated cannot probe the shared helper");
  assert.match(authed.err, /permission denied for function pms_folio_source_consumed_cents/, "function-level EXECUTE denial");
  // Granting it to authenticated flips availability closed.
  applyHarness();
  psql(`grant execute on function public.pms_folio_source_consumed_cents(uuid,uuid) to authenticated;`);
  assert.equal(psql(`select (public.front_office_capabilities()->'financialTransactions'->>'available');`).trim(), "false", "shared helper reachable → not v4-ready");
  // Dropping the shared helper flips availability closed.
  applyHarness();
  psql(`drop function public.pms_folio_source_consumed_cents(uuid, uuid) cascade;`);
  assert.equal(psql(`select (public.front_office_capabilities()->'financialTransactions'->>'available');`).trim(), "false", "missing shared helper → not v4-ready");
  // Anti-downgrade v4 → v3 rejected.
  applyHarness();
  const down = spawnSync("psql", ["-v", "ON_ERROR_STOP=1", "-qAt", URL as string, "-c",
    `update public.application_capabilities set capability_version=3 where capability_key='financial_transaction_hardening';`], { encoding: "utf8" });
  assert.notEqual(down.status, 0, "v4 → v3 downgrade rejected");
  assert.match(down.stderr, /capability_version_downgrade/, "typed downgrade error");
});

run("source allocation migration: prerequisite fail-fast + idempotent re-run", () => {
  // (a) missing prerequisite: apply through 20260721180000 only (no transfer RPC /
  //     transfer_group_id), then the v4 migration must abort before any change.
  psql("drop schema if exists public cascade; create schema public; drop schema if exists auth cascade;");
  psqlFile(path.join(HARNESS, "bootstrap.sql"));
  for (const f of readdirSync(MIGRATIONS).filter((n) => n.endsWith(".sql")).sort()) {
    psqlFile(path.join(MIGRATIONS, f));
    if (f === "20260721180000_front_office_financial_idempotency_corrections.sql") break;
  }
  const missing = spawnSync("psql", ["-v", "ON_ERROR_STOP=1", "-q", URL as string, "-f", SOURCE_ALLOC_SQL], { encoding: "utf8" });
  assert.notEqual(missing.status, 0, "aborts without the v3 prerequisites");
  assert.match(missing.stderr, /migration_prerequisite_missing/, "typed prerequisite error");
  assert.equal(psql(`select count(*) from pg_proc where proname='pms_folio_source_consumed_cents';`).trim(), "0", "no partial object leak (shared helper absent)");

  // (b) idempotent re-run on a fully-migrated DB.
  applyHarness();
  const countObjects = () => psql(`select count(*) from pg_proc where proname in ('pms_folio_source_consumed_cents','transfer_folio_amount','create_folio_correction');`).trim();
  const o0 = countObjects();
  const rows0 = psql(`select count(*) from public.application_capabilities;`).trim();
  psqlFile(SOURCE_ALLOC_SQL);
  assert.equal(countObjects(), o0, "no duplicate functions after re-run");
  assert.equal(psql(`select count(*) from public.application_capabilities;`).trim(), rows0, "no duplicate capability rows");
  assert.equal(psql(`select capability_version from public.application_capabilities where capability_key='financial_transaction_hardening';`).trim(), "4", "version stays 4 on re-run");
});

run('reception read models: all-date paged search, literal tokens, tenant and finance role boundaries', async () => {
  applyHarness();seedRoleMembers();
  const rid=createAs(U_FRONT,R101,'2080-01-01','2080-01-03');
  psql(`update public.guests set first_name='İpek',last_name='Çağrı',phone='5559988' where id='${GA1}';`);
  asUser(U_FRONT,`select public.create_pms_reservation('${HA}',null,'confirmed','2081-01-01','2081-01-03',1,0,null,'overnight',null,null,null,null,null,null,null,'${GA1}',null,null) from generate_series(1,53)`);
  const search=(q:string,offset=0)=>jparse(asUser(U_FRONT,`select public.search_reception_stays('${HA}','${q}',${offset})`)) as {rows:{id:string}[];hasMore:boolean};
  const room=search('101');assert.equal(room.rows[0].id,rid);
  const first=search('ipek cagri');assert.equal(first.rows.length,50);assert.equal(first.hasMore,true);
  const second=search('5559988',50);assert.equal(second.rows.length,4);assert.equal(second.hasMore,false);
  assert.equal(new Set([...first.rows,...second.rows].map((r:{id:string})=>r.id)).size,54);
  assert.equal(search('%').rows.length,0,'input is literal, never LIKE or SQL syntax');
  assert.notEqual((await asUserExpectFail(U1,`select public.search_reception_stays('bbbbbbbb-0000-0000-0000-00000000000b','Grace',0)`)).code,0);
  assert.notEqual((await asUserExpectFail(U_HOUSE,`select public.read_reception_account('${HA}','${rid}')`)).code,0);
  assert.notEqual((await asUserExpectFail(U_STAFF,`select public.read_reception_account('${HA}','${rid}')`)).code,0);
  for (const role of ['anon','service_role']) assert.equal(psql(`select has_function_privilege('${role}','public.read_reception_account(uuid,uuid)','EXECUTE')`).trim(),'f');
});

run('reception account: complete signed folio aggregation independent of the five-row preview', async()=>{
  applyHarness();seedRoleMembers();
  const rid=createAs(U_FRONT,R101,'2082-01-01','2082-01-03');
  asUser(U_FRONT,`select public.create_folio_charge('${HA}','${rid}','extra',1,100,0,null,null,null,null,null,null,null,'desk-long-'||g) from generate_series(1,120) g`);
  asUser(U_ACCT,`select public.create_folio_correction('${HA}','${rid}',null,'discount',13000,'adjustment',null,null,null,null,'approved adjustment','desk-long-correction')`);
  const snapshot=jparse(asUser(U_FRONT,`select public.read_reception_account('${HA}','${rid}')`)) as {entry_count:number;unbilled_count:number;entries:unknown[];unbilled_cents:number;balance:{open_cents:number};fiscal_pending:boolean};
  assert.equal(snapshot.entry_count,121);
  assert.equal(snapshot.unbilled_count,121);
  assert.equal(snapshot.entries.length,5);
  assert.equal(snapshot.unbilled_cents,-1000,'full signed sum, not a lower bound from a truncated page');
  assert.equal(snapshot.balance.open_cents,0,'unbilled entries never redefine the canonical invoice receivable');
  assert.equal(snapshot.fiscal_pending,false);
  assert.notEqual((await asUserExpectFail('22222222-0000-0000-0000-000000000002',`select public.read_reception_account('${HA}','${rid}')`)).code,0);
});
