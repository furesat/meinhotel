/* eslint-disable @typescript-eslint/no-explicit-any */
import test from "node:test";
import assert from "node:assert/strict";
import {
  addPmsReservationGuest,
  createPmsReservation,
  isPmsMigrationUnavailable,
  pmsErrorMessage,
  removePmsReservationGuest,
  setPmsReservationPlacement,
  transitionPmsReservation,
  updatePmsReservation,
  type CreatePmsReservationInput,
} from "../lib/reservations/transactions";

// A db double that answers exactly one .rpc(...) call and records EVERY table
// access. Every authenticated reservation mutation must happen only inside the
// RPC, so any .from(...) here would be a forbidden non-atomic write.
function makeRpcDb(rpcResult: { data: any; error: any }) {
  const calls = { from: [] as string[], rpc: [] as Array<{ name: string; args: any }> };
  const db: any = {
    calls,
    from(table: string) {
      calls.from.push(table);
      const chain: any = new Proxy({}, { get: () => () => chain });
      return chain;
    },
    rpc(name: string, args: any) {
      calls.rpc.push({ name, args });
      return Promise.resolve(rpcResult);
    },
  };
  return db;
}

const createInput: CreatePmsReservationInput = {
  hotelId: "11111111-1111-1111-1111-111111111111",
  roomId: "22222222-2222-4222-8222-222222222222",
  status: "confirmed",
  checkIn: "2026-09-10",
  checkOut: "2026-09-12",
  adults: 2,
  children: 0,
  notes: null,
  reservationType: "overnight",
  boardTypeId: null,
  rateTypeId: null,
  agencyId: null,
  marketId: null,
  segmentId: null,
  sourceId: null,
  ratePlanId: null,
  primaryGuestId: null,
  guest: { first_name: "Ada", last_name: "Lovelace" },
  additionalGuests: [],
};

test("a successful create returns ids and touches no table directly", async () => {
  const db = makeRpcDb({ data: { reservation_id: "res-1", primary_guest_id: "guest-1" }, error: null });
  const outcome = await createPmsReservation(db, createInput);
  assert.deepEqual(outcome, { ok: true, data: { reservationId: "res-1", primaryGuestId: "guest-1" } });
  assert.equal(db.calls.rpc.length, 1);
  assert.equal(db.calls.rpc[0].name, "create_pms_reservation");
  assert.deepEqual(db.calls.from, [], "no table may be accessed directly");
});

test("a missing RPC fails closed as migration_unavailable with NO direct fallback", async () => {
  // PostgREST reports a missing function as PGRST202.
  for (const error of [
    { code: "PGRST202", message: "Could not find the function public.create_pms_reservation in the schema cache" },
    { code: "42883", message: "function public.create_pms_reservation(...) does not exist" },
  ]) {
    const db = makeRpcDb({ data: null, error });
    const outcome = await createPmsReservation(db, createInput);
    assert.deepEqual(outcome, { ok: false, code: "migration_unavailable" });
    assert.deepEqual(db.calls.from, [], "no guest / reservation / stay write outside the RPC");
  }
});

test("no guest is created when the RPC is unavailable", async () => {
  const db = makeRpcDb({ data: null, error: { code: "PGRST202", message: "schema cache" } });
  const outcome = await createPmsReservation(db, createInput);
  assert.equal(outcome.ok, false);
  assert.equal(db.calls.from.filter((t: string) => t === "guests").length, 0);
  assert.deepEqual(db.calls.from, []);
});

test("stable SQLSTATEs map to typed outcomes (no human-message parsing)", async () => {
  const cases: Array<[string, string]> = [
    ["PT404", "not_found"],
    ["PT409", "invalid_transition"],
    ["PT410", "room_unavailable"],
    ["23P01", "room_unavailable"],
    ["PT411", "room_not_sellable"],
    ["PT412", "room_required"],
    ["PT422", "duplicate_guest"],
    ["PT423", "duplicate_reservation"],
    ["PT424", "cancel_reason_required"],
    ["PT425", "registration_locked"],
    ["PT403", "invalid_tenant_reference"],
    ["PT401", "forbidden"],
    ["PT400", "guest_name_required"],
  ];
  for (const [sqlstate, code] of cases) {
    const db = makeRpcDb({ data: null, error: { code: sqlstate, message: "irrelevant human text" } });
    const outcome = await createPmsReservation(db, createInput);
    assert.equal(outcome.ok, false);
    assert.equal((outcome as any).code, code, `${sqlstate} → ${code}`);
    assert.deepEqual(db.calls.from, []);
  }
});

test("machine tokens map when a proxy rewrites the SQLSTATE", async () => {
  const db = makeRpcDb({ data: null, error: { code: undefined, message: "pms_duplicate_reservation" } });
  const outcome = await createPmsReservation(db, createInput);
  assert.deepEqual(outcome, { ok: false, code: "duplicate_reservation" });
});

test("occupant SQL tokens override shared PT400 and stay typed", async () => {
  for (const [message, code] of [
    ["occupant_context_invalid", "occupant_context_invalid"],
    ["occupant_count_mismatch", "occupant_count_mismatch"],
    ["occupant_slot_invalid", "occupant_slot_invalid"],
    ["occupant_duplicate", "occupant_duplicate"],
    ["primary_as_additional", "primary_as_additional"],
    ["occupant_cross_hotel", "occupant_cross_hotel"],
  ] as const) {
    const db = makeRpcDb({ data: null, error: { code: "PT400", message } });
    const outcome = await createPmsReservation(db, createInput);
    assert.equal(outcome.ok, false);
    assert.equal((outcome as any).code, code);
    assert.doesNotMatch(pmsErrorMessage(code), /SQL|reservation_occupants|PGRST/i);
  }
});

test("room sellability detail is carried through for a specific message", async () => {
  const db = makeRpcDb({ data: null, error: { code: "PT411", message: "pms_room_not_sellable", details: "inspection" } });
  const outcome = await createPmsReservation(db, createInput);
  assert.equal(outcome.ok, false);
  assert.equal((outcome as any).code, "room_not_sellable");
  assert.equal((outcome as any).detail, "inspection");
  assert.match(pmsErrorMessage("room_not_sellable", "inspection"), /inspected/);
});

test("every wrapper is a single-RPC, no-direct-write call", async () => {
  const ok = { data: { reservation_id: "r", primary_guest_id: "g", room_id: "room", status: "checked_in", guest_id: "g2" }, error: null };
  const wrappers: Array<[string, (db: any) => Promise<any>]> = [
    ["create_pms_reservation", (db) => createPmsReservation(db, createInput)],
    ["update_pms_reservation", (db) => updatePmsReservation(db, { ...createInput, reservationId: "r" } as any)],
    ["set_pms_reservation_placement", (db) => setPmsReservationPlacement(db, { hotelId: "h", reservationId: "r", roomId: null, checkIn: null, checkOut: null, auto: true })],
    ["transition_pms_reservation", (db) => transitionPmsReservation(db, { hotelId: "h", reservationId: "r", targetStatus: "checked_in", cancelReasonId: null, cancelNote: null })],
    ["add_pms_reservation_guest", (db) => addPmsReservationGuest(db, { hotelId: "h", reservationId: "r", guestId: "g" })],
    ["remove_pms_reservation_guest", (db) => removePmsReservationGuest(db, { hotelId: "h", reservationId: "r", guestId: "g" })],
  ];
  for (const [name, run] of wrappers) {
    const db = makeRpcDb(ok);
    await run(db);
    assert.equal(db.calls.rpc.length, 1);
    assert.equal(db.calls.rpc[0].name, name);
    assert.deepEqual(db.calls.from, [], `${name} must not touch a table directly`);
  }
});

test("isPmsMigrationUnavailable classifies infra errors, not business errors", () => {
  assert.equal(isPmsMigrationUnavailable({ code: "PGRST202", message: "x" }), true);
  assert.equal(isPmsMigrationUnavailable({ code: "42883", message: "does not exist" }), true);
  assert.equal(isPmsMigrationUnavailable({ message: "Could not find the function public.update_pms_reservation" }), true);
  assert.equal(isPmsMigrationUnavailable({ code: "PT410", message: "pms_room_unavailable" }), false);
  assert.equal(isPmsMigrationUnavailable(null), false);
});

test("migration_unavailable surfaces the fail-closed message", () => {
  assert.match(pmsErrorMessage("migration_unavailable"), /Apply the latest database migration/);
});

test("registration_locked maps to a card-history message", () => {
  assert.match(pmsErrorMessage("registration_locked"), /completed or verified registration/i);
  assert.match(pmsErrorMessage("registration_locked", "clear_room"), /cannot be cleared/i);
  assert.match(pmsErrorMessage("registration_locked", "room_change"), /cannot be moved to another room/i);
});

// Hardening 202607170003: hotel policy is derived in the DB, NEVER passed by the
// caller. The RPC argument payloads must therefore carry no policy flags.
test("no wrapper sends a business-policy flag to the database", async () => {
  const policyKeys = [
    "p_require_inspection",
    "p_catch_duplicate",
    "p_dup_email",
    "p_dup_phone",
    "p_dup_passport",
    "p_cancel_reason_required",
    "p_has_active_cancel_reasons",
    "p_auto_dirty_on_checkout",
    "p_room_status_after_cancel",
  ];
  const ok = { data: { reservation_id: "r", primary_guest_id: "g", room_id: "room", status: "checked_in", guest_id: "g2" }, error: null };
  const runners: Array<(db: any) => Promise<any>> = [
    (db) => createPmsReservation(db, createInput),
    (db) => updatePmsReservation(db, { ...createInput, reservationId: "r" } as any),
    (db) => setPmsReservationPlacement(db, { hotelId: "h", reservationId: "r", roomId: "x", checkIn: null, checkOut: null, auto: false }),
    (db) => transitionPmsReservation(db, { hotelId: "h", reservationId: "r", targetStatus: "cancelled", cancelReasonId: null, cancelNote: null }),
  ];
  for (const run of runners) {
    const db = makeRpcDb(ok);
    await run(db);
    const args = db.calls.rpc[0].args;
    for (const key of policyKeys) {
      assert.ok(!(key in args), `${db.calls.rpc[0].name} must not send ${key}`);
    }
  }
});
