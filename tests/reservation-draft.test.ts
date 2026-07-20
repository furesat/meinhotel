// Reception reservation-draft rules: date arithmetic, pre-submit validation,
// availability preview and the optimistic calendar overlay merge.
import test from "node:test";
import assert from "node:assert/strict";
import {
  findRoomConflicts,
  mergeReservations,
  nightsBetween,
  occupiedRoomIds,
  reconciledLocalIds,
  validateReservationDraft,
} from "../lib/front-office/reservation-draft";
import { toSelectedGuest } from "../lib/front-office/guest-selection";

const HOTEL = "aaaaaaaa-0000-0000-0000-00000000000a";
const GUEST = toSelectedGuest(
  { id: "g1", hotel_id: HOTEL, first_name: "Ada", last_name: "Lovelace", email: null, phone: null },
  HOTEL,
);

function draft(overrides: Partial<Parameters<typeof validateReservationDraft>[0]> = {}) {
  return {
    hotelId: HOTEL,
    guest: GUEST,
    roomId: "r1",
    checkIn: "2036-05-01",
    checkOut: "2036-05-03",
    adults: 2,
    children: 0,
    roomCapacity: 3,
    ...overrides,
  };
}

// ── Nights ───────────────────────────────────────────────────────────────────

test("nightsBetween treats check-in inclusive, check-out exclusive", () => {
  assert.equal(nightsBetween("2036-05-01", "2036-05-02"), 1);
  assert.equal(nightsBetween("2036-05-01", "2036-05-03"), 2);
  assert.equal(nightsBetween("2036-05-01", "2036-05-01"), 0);
  assert.equal(nightsBetween("2036-05-03", "2036-05-01"), -2);
  assert.equal(nightsBetween("bad", "2036-05-01"), 0);
});

// ── Validation ───────────────────────────────────────────────────────────────

test("a complete draft validates clean", () => {
  assert.deepEqual(validateReservationDraft(draft()), []);
});

test("a visible guest label without an id is NOT a selection", () => {
  const errors = validateReservationDraft(draft({ guest: null }));
  assert.equal(errors.length, 1);
  assert.equal(errors[0].field, "guest");
});

test("a guest id from another hotel is rejected before submit", () => {
  const foreign = { ...GUEST, hotelId: "bbbbbbbb-0000-0000-0000-00000000000b" };
  const errors = validateReservationDraft(draft({ guest: foreign }));
  assert.equal(errors[0].field, "guest");
  assert.match(errors[0].message, /otele ait değil/);
});

test("identical check-in and check-out is rejected (no zero-night stays)", () => {
  const errors = validateReservationDraft(draft({ checkOut: "2036-05-01" }));
  assert.equal(errors[0].field, "check_out");
});

test("check-out before check-in is rejected", () => {
  const errors = validateReservationDraft(draft({ checkOut: "2036-04-30" }));
  assert.equal(errors[0].field, "check_out");
});

test("occupancy must fit the selected room capacity", () => {
  const errors = validateReservationDraft(draft({ adults: 2, children: 2, roomCapacity: 3 }));
  assert.equal(errors.length, 1);
  assert.equal(errors[0].field, "adults");
  assert.match(errors[0].message, /Kapasite|kapasitesi/i);
});

test("capacity is not enforced without a selected room", () => {
  assert.deepEqual(
    validateReservationDraft(draft({ roomId: null, adults: 5, children: 3, roomCapacity: null })),
    [],
  );
});

test("adults below one and negative children fail", () => {
  const errors = validateReservationDraft(draft({ adults: 0, children: -1 }));
  assert.deepEqual(errors.map((e) => e.field).sort(), ["adults", "children"]);
});

test("several failures are all reported (validation summary source)", () => {
  const errors = validateReservationDraft(
    draft({ guest: null, checkOut: "2036-05-01", adults: 0 }),
  );
  assert.equal(errors.length, 3);
});

// ── Availability preview ─────────────────────────────────────────────────────

const RESERVATIONS = [
  { id: "b1", room_id: "r1", status: "confirmed", check_in: "2036-05-02", check_out: "2036-05-04" },
  { id: "b2", room_id: "r1", status: "cancelled", check_in: "2036-05-01", check_out: "2036-05-09" },
  { id: "b3", room_id: "r1", status: "inquiry", check_in: "2036-05-01", check_out: "2036-05-09" },
  { id: "b4", room_id: "r2", status: "checked_in", check_in: "2036-05-01", check_out: "2036-05-05" },
  { id: "b5", room_id: null, status: "confirmed", check_in: "2036-05-01", check_out: "2036-05-05" },
];

test("findRoomConflicts sees only blocking overlaps on the same room", () => {
  assert.deepEqual(
    findRoomConflicts(RESERVATIONS, "r1", "2036-05-01", "2036-05-03").map((r) => r.id),
    ["b1"],
  );
});

test("back-to-back stays do not conflict (check-out day is free)", () => {
  assert.deepEqual(findRoomConflicts(RESERVATIONS, "r1", "2036-05-04", "2036-05-06"), []);
  assert.deepEqual(findRoomConflicts(RESERVATIONS, "r1", "2036-04-29", "2036-05-02"), []);
});

test("findRoomConflicts can exclude the reservation being edited", () => {
  assert.deepEqual(
    findRoomConflicts(RESERVATIONS, "r1", "2036-05-01", "2036-05-05", "b1"),
    [],
  );
});

test("occupiedRoomIds collects rooms with blocking overlaps only", () => {
  const occupied = occupiedRoomIds(RESERVATIONS, "2036-05-01", "2036-05-03");
  assert.deepEqual([...occupied].sort(), ["r1", "r2"]);
  assert.equal(occupiedRoomIds(RESERVATIONS, "2036-06-01", "2036-06-03").size, 0);
});

// ── Optimistic overlay merge ─────────────────────────────────────────────────

test("mergeReservations keeps the server row on id collision (no visual duplicates)", () => {
  const server = [{ id: "x", note: "server" }];
  const local = [{ id: "x", note: "optimistic" }, { id: "y", note: "pending" }];
  const merged = mergeReservations(server, local) as { id: string; note: string }[];
  assert.deepEqual(merged.map((r) => `${r.id}:${r.note}`), ["x:server", "y:pending"]);
});

test("reconciledLocalIds reports overlay rows the server now contains", () => {
  const server = [{ id: "x" }, { id: "z" }];
  const local = [{ id: "x" }, { id: "y" }];
  assert.deepEqual(reconciledLocalIds(server, local), ["x"]);
});
