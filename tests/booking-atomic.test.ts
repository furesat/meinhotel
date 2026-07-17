/* eslint-disable @typescript-eslint/no-explicit-any */
import test from "node:test";
import assert from "node:assert/strict";
import {
  createReservationViaRpc,
  isBookingInfraUnavailable,
  isSoldOut,
  type AtomicReservationInput,
} from "../lib/booking/create-reservation";

// A db double that answers exactly one .rpc(...) call and records EVERY table
// access. The public booking flow must create a guest / reservation only inside
// the RPC, so any .from(...) call here would be a forbidden non-atomic write.
function makeRpcDb(rpcResult: { data: any; error: any }) {
  const calls = { from: [] as string[], rpc: [] as Array<{ name: string; args: any }> };
  const db: any = {
    calls,
    from(table: string) {
      calls.from.push(table);
      // Return a chainable no-op so a stray write does not crash — it is caught
      // by asserting calls.from stayed empty.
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

const input: AtomicReservationInput = {
  hotelId: "11111111-1111-1111-1111-111111111111",
  roomTypeId: "22222222-2222-4222-8222-222222222222",
  ratePlanId: "33333333-3333-4333-8333-333333333333",
  boardTypeId: null,
  rateTypeId: null,
  agencyId: null,
  marketId: null,
  segmentId: null,
  sourceId: null,
  status: "confirmed",
  checkIn: "2026-09-10",
  checkOut: "2026-09-12",
  adults: 2,
  children: 0,
  notes: "test",
  guest: { firstName: "Ada", lastName: "Lovelace", email: "ada@example.com", phone: "+90 555 000 00 00", birthDate: null },
};

test("a successful RPC returns the reservation id and touches no table directly", async () => {
  const db = makeRpcDb({ data: "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee", error: null });
  const outcome = await createReservationViaRpc(db, input);
  assert.deepEqual(outcome, { ok: true, reservationId: "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee" });
  assert.equal(db.calls.rpc.length, 1);
  assert.equal(db.calls.rpc[0].name, "create_public_booking");
  assert.deepEqual(db.calls.from, []);
});

test("a missing RPC does NOT fall back to a non-atomic insert", async () => {
  // PostgREST reports a missing function as PGRST202.
  const db = makeRpcDb({
    data: null,
    error: { code: "PGRST202", message: "Could not find the function public.create_public_booking in the schema cache" },
  });
  const outcome = await createReservationViaRpc(db, input);
  assert.deepEqual(outcome, { ok: false, reason: "unavailable" });
  // The whole point: no guest/reservation insert path was ever attempted.
  assert.deepEqual(db.calls.from, [], "no table may be accessed when the RPC is unavailable");
});

test("no guest is created when the RPC is unavailable", async () => {
  const db = makeRpcDb({
    data: null,
    error: { code: "42883", message: 'function public.create_public_booking(...) does not exist' },
  });
  const outcome = await createReservationViaRpc(db, input);
  assert.equal(outcome.ok, false);
  assert.equal(db.calls.from.filter((t: string) => t === "guests").length, 0);
  assert.deepEqual(db.calls.from, []);
});

test("a missing reservations.room_type_id column also fails closed as unavailable", async () => {
  const db = makeRpcDb({
    data: null,
    error: { code: "42703", message: 'column "room_type_id" of relation "reservations" does not exist' },
  });
  const outcome = await createReservationViaRpc(db, input);
  assert.deepEqual(outcome, { ok: false, reason: "unavailable" });
  assert.deepEqual(db.calls.from, []);
});

test("a sold-out RPC result is surfaced distinctly and writes nothing", async () => {
  const db = makeRpcDb({ data: null, error: { code: "P0001", message: "booking_sold_out" } });
  const outcome = await createReservationViaRpc(db, input);
  assert.deepEqual(outcome, { ok: false, reason: "sold_out" });
  assert.deepEqual(db.calls.from, []);
});

test("any other RPC error fails closed (generic error) and writes nothing", async () => {
  const db = makeRpcDb({ data: null, error: { code: "23505", message: "some unexpected constraint" } });
  const outcome = await createReservationViaRpc(db, input);
  assert.deepEqual(outcome, { ok: false, reason: "error" });
  assert.deepEqual(db.calls.from, []);
});

test("error classifiers distinguish unavailable vs sold-out", () => {
  assert.equal(isSoldOut({ message: "booking_sold_out" }), true);
  assert.equal(isSoldOut({ message: "booking_sold_out" }) && isBookingInfraUnavailable({ message: "booking_sold_out" }), false);
  assert.equal(isBookingInfraUnavailable({ code: "PGRST202", message: "x" }), true);
  assert.equal(isBookingInfraUnavailable({ code: "42703", message: 'column "room_type_id" does not exist' }), true);
  assert.equal(isBookingInfraUnavailable(null), false);
  assert.equal(isBookingInfraUnavailable({ code: "23505", message: "dup" }), false);
});
