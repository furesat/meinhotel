import test from "node:test";
import assert from "node:assert/strict";
import {
  blocksForRoom,
  buildAvailableRoomOptions,
  dateValidity,
  excludePickedInOtherRows,
  roomStateAfterChange,
  selectableRoomOptions,
  selectedRoomNeedsRepick,
  stayOverlaps,
  unavailableRoomOptions,
  type RoomInput,
  type StayBlock,
} from "../lib/front-office/room-availability";

// The canonical availability policy (#16). One overlap + capacity + sellability
// computation reused by every room selector; the authoritative DATA is loaded
// server-side and fed into this pure module.

const room = (id: string, over: Partial<RoomInput> = {}): RoomInput => ({
  id,
  number: id,
  housekeeping_status: "clean",
  is_active: true,
  category_id: "std",
  room_categories: { name: "Standard", code: "STD", min_occupancy: 1, max_occupancy: 2, max_adults: 2, max_children: 1 },
  ...over,
});

const block = (over: Partial<StayBlock> = {}): StayBlock => ({
  reservation_id: "r1",
  room_id: "101",
  status: "reserved",
  source: "room_stay",
  check_in: "2026-07-20",
  check_out: "2026-07-25",
  ...over,
});

const RANGE = { from: "2026-07-22", to: "2026-07-24" };

test("checkout-day turnover does not overlap (check-out exclusive)", () => {
  assert.equal(stayOverlaps({ check_in: "2026-07-20", check_out: "2026-07-25" }, "2026-07-25", "2026-07-28"), false);
  assert.equal(stayOverlaps({ check_in: "2026-07-20", check_out: "2026-07-25" }, "2026-07-24", "2026-07-28"), true);
});

test("dates fail closed: empty → dates_required, backwards → invalid_date_range", () => {
  assert.equal(dateValidity("", ""), "dates_required");
  assert.equal(dateValidity("2026-07-24", "2026-07-20"), "invalid_date_range");
  assert.equal(dateValidity("2026-07-20", "2026-07-24"), "ok");
  // No room is offered until dates are valid.
  assert.equal(buildAvailableRoomOptions([room("101")], [], { from: "", to: "" })[0].state, "dates_required");
  assert.equal(buildAvailableRoomOptions([room("101")], [], { from: "2026-07-24", to: "2026-07-20" })[0].state, "invalid_date_range");
  assert.equal(selectableRoomOptions(buildAvailableRoomOptions([room("101")], [], { from: "", to: "" })).length, 0);
});

test("a reserved room_stay blocks; in_house blocks", () => {
  for (const status of ["reserved", "in_house"]) {
    const options = buildAvailableRoomOptions([room("101")], [block({ status, source: "room_stay" })], RANGE);
    assert.equal(options[0].state, "occupied", `room_stay ${status} blocks`);
  }
});

test("reservation source blocks on confirmed/checked_in only", () => {
  assert.equal(buildAvailableRoomOptions([room("101")], [block({ status: "confirmed", source: "reservation" })], RANGE)[0].state, "occupied");
  assert.equal(buildAvailableRoomOptions([room("101")], [block({ status: "checked_in", source: "reservation" })], RANGE)[0].state, "occupied");
  // inquiry / cancelled / checked_out / no_show never block.
  for (const status of ["inquiry", "cancelled", "checked_out", "no_show"]) {
    assert.equal(buildAvailableRoomOptions([room("101")], [block({ status, source: "reservation" })], RANGE)[0].state, "available", `${status} does not block`);
  }
  for (const status of ["departed", "cancelled", "no_show", "archived"]) {
    assert.equal(buildAvailableRoomOptions([room("101")], [block({ status, source: "room_stay" })], RANGE)[0].state, "available", `room_stay ${status} does not block`);
  }
});

test("the same reservation across reservation + room_stay rows counts once", () => {
  const blocks = [
    block({ reservation_id: "res-A", room_id: "101", status: "reserved", source: "room_stay" }),
    block({ reservation_id: "res-A", room_id: "101", status: "confirmed", source: "reservation" }),
  ];
  const resolved = blocksForRoom(blocks, "101", RANGE);
  assert.equal(resolved.length, 1, "deduped by owning reservation across sources");
});

test("a room_stay with no reservations.room_id still blocks (its own room_id)", () => {
  const blocks = [block({ reservation_id: "res-A", room_id: "101", status: "reserved", source: "room_stay" })];
  assert.equal(buildAvailableRoomOptions([room("101")], blocks, RANGE)[0].state, "occupied");
});

test("a reservation being edited does not conflict with itself", () => {
  const blocks = [block({ reservation_id: "res-A", room_id: "101", status: "in_house", source: "room_stay" })];
  const options = buildAvailableRoomOptions([room("101")], blocks, { ...RANGE, excludeReservationId: "res-A" });
  assert.equal(options[0].state, "available");
});

test("after a date change, another reservation's conflict forces a re-pick", () => {
  const blocks = [
    block({ reservation_id: "res-A", room_id: "101", check_in: "2026-07-20", check_out: "2026-07-25" }),
    block({ reservation_id: "res-B", room_id: "101", check_in: "2026-07-26", check_out: "2026-07-30" }),
  ];
  const options = buildAvailableRoomOptions([room("101")], blocks, { from: "2026-07-26", to: "2026-07-28", excludeReservationId: "res-A" });
  assert.equal(roomStateAfterChange(options, "101"), "occupied");
  assert.equal(selectedRoomNeedsRepick(options, "101"), true);
});

test("capacity: adult / child / total overflow, exact fit, missing data fail-safe", () => {
  // max_adults 2, max_children 1, max_occupancy 2.
  assert.equal(buildAvailableRoomOptions([room("1")], [], { ...RANGE, adults: 3, children: 0 })[0].state, "adult_capacity");
  assert.equal(buildAvailableRoomOptions([room("1")], [], { ...RANGE, adults: 1, children: 2 })[0].state, "child_capacity");
  assert.equal(buildAvailableRoomOptions([room("1")], [], { ...RANGE, adults: 2, children: 1 })[0].state, "total_capacity");
  assert.equal(buildAvailableRoomOptions([room("1")], [], { ...RANGE, adults: 2, children: 0 })[0].state, "available", "exact fit");
  // Missing capacity metadata → treated as unlimited (documented fail-safe).
  const noMeta = room("1", { room_categories: { code: "X" } });
  assert.equal(buildAvailableRoomOptions([noMeta], [], { ...RANGE, adults: 9, children: 9 })[0].state, "available");
});

test("below-min occupancy is flagged only when a minimum applies", () => {
  const minTwo = room("1", { room_categories: { code: "SUI", min_occupancy: 2, max_occupancy: 4, max_adults: 4, max_children: 2 } });
  assert.equal(buildAvailableRoomOptions([minTwo], [], { ...RANGE, adults: 1, children: 0 })[0].state, "below_min");
  assert.equal(buildAvailableRoomOptions([minTwo], [], { ...RANGE, adults: 2, children: 0 })[0].state, "available");
});

test("sellability: inactive, out-of-order, maintenance, inspection, wrong type", () => {
  assert.equal(buildAvailableRoomOptions([room("1", { is_active: false })], [], RANGE)[0].state, "inactive");
  assert.equal(buildAvailableRoomOptions([room("1", { housekeeping_status: "out_of_order" })], [], RANGE)[0].state, "out_of_order");
  assert.equal(buildAvailableRoomOptions([room("1", { maintenance_blocked: true })], [], RANGE)[0].state, "maintenance_block");
  // Inspection required + status not 'inspected' → not_inspected (matches RPC).
  assert.equal(buildAvailableRoomOptions([room("1", { housekeeping_status: "clean" })], [], { ...RANGE, requireInspection: true })[0].state, "not_inspected");
  assert.equal(buildAvailableRoomOptions([room("1", { housekeeping_status: "inspected" })], [], { ...RANGE, requireInspection: true })[0].state, "available");
  assert.equal(buildAvailableRoomOptions([room("1", { category_id: "suite" })], [], { ...RANGE, roomTypeId: "std" })[0].state, "wrong_type");
});

test("occupied by exactly one reservation exposes its id", () => {
  const one = buildAvailableRoomOptions([room("101")], [block({ reservation_id: "res-A" })], RANGE);
  assert.equal(one[0].currentlyAssignedToReservationId, "res-A");
});

test("multi-row group de-dup: a room picked in another overlapping row is removed", () => {
  const options = buildAvailableRoomOptions([room("101"), room("102")], [], RANGE);
  const deduped = excludePickedInOtherRows(options, [{ roomId: "101", from: "2026-07-22", to: "2026-07-24" }], "2026-07-23", "2026-07-24");
  assert.equal(deduped.find((o) => o.id === "101")?.state, "occupied");
  assert.equal(deduped.find((o) => o.id === "102")?.state, "available");
  // A non-overlapping row does NOT remove the room.
  const notOverlap = excludePickedInOtherRows(options, [{ roomId: "101", from: "2026-08-01", to: "2026-08-03" }], "2026-07-23", "2026-07-24");
  assert.equal(notOverlap.find((o) => o.id === "101")?.state, "available");
});

test("unavailable options are exposed separately and never selectable", () => {
  const rooms = [room("101"), room("102", { housekeeping_status: "out_of_order" })];
  const options = buildAvailableRoomOptions(rooms, [block({ room_id: "101" })], RANGE);
  assert.deepEqual(unavailableRoomOptions(options).map((o) => o.id).sort(), ["101", "102"]);
  assert.equal(selectableRoomOptions(options).length, 0);
});
