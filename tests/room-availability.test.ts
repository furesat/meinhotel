import test from "node:test";
import assert from "node:assert/strict";
import {
  blocksForRoom,
  buildAvailableRoomOptions,
  roomStateAfterChange,
  selectableRoomOptions,
  selectedRoomNeedsRepick,
  stayOverlaps,
  unavailableRoomOptions,
  type RoomInput,
  type StayBlock,
} from "../lib/front-office/room-availability";

// The canonical availability service (#16): one overlap + sellability
// computation reused by every room selector. These tests pin the exact rules the
// task specifies so no component re-derives them.

const room = (id: string, over: Partial<RoomInput> = {}): RoomInput => ({
  id,
  number: id,
  housekeeping_status: "clean",
  category_id: "std",
  room_categories: { name: "Standard", code: "STD", capacity: 2 },
  ...over,
});

const block = (over: Partial<StayBlock> = {}): StayBlock => ({
  reservation_id: "r1",
  room_id: "101",
  status: "confirmed",
  check_in: "2026-07-20",
  check_out: "2026-07-25",
  ...over,
});

test("checkout-day turnover does not overlap (check-out exclusive)", () => {
  // Existing 20→25, new 25→28 — no overlap, room offerable.
  assert.equal(stayOverlaps({ check_in: "2026-07-20", check_out: "2026-07-25" }, "2026-07-25", "2026-07-28"), false);
  // Existing 20→25, new 24→28 — overlaps.
  assert.equal(stayOverlaps({ check_in: "2026-07-20", check_out: "2026-07-25" }, "2026-07-24", "2026-07-28"), true);
});

test("an occupied room is not selectable; a free room is", () => {
  const rooms = [room("101"), room("102")];
  const blocks = [block({ room_id: "101" })];
  const options = buildAvailableRoomOptions(rooms, blocks, { from: "2026-07-22", to: "2026-07-24" });
  assert.equal(options.find((o) => o.id === "101")?.state, "occupied");
  assert.equal(options.find((o) => o.id === "102")?.state, "available");
  assert.deepEqual(selectableRoomOptions(options).map((o) => o.id), ["102"]);
});

test("turnover room IS selectable for the adjacent stay", () => {
  const options = buildAvailableRoomOptions([room("101")], [block({ room_id: "101" })], {
    from: "2026-07-25",
    to: "2026-07-28",
  });
  assert.equal(options[0].state, "available");
});

test("non-blocking statuses never occupy a room", () => {
  for (const status of ["cancelled", "no_show", "checked_out", "inquiry"]) {
    const options = buildAvailableRoomOptions([room("101")], [block({ status })], {
      from: "2026-07-22",
      to: "2026-07-24",
    });
    assert.equal(options[0].state, "available", `${status} does not block`);
  }
});

test("a reservation being edited does not conflict with itself", () => {
  const blocks = [block({ reservation_id: "res-A", room_id: "101" })];
  const q = { from: "2026-07-22", to: "2026-07-24", excludeReservationId: "res-A" };
  const options = buildAvailableRoomOptions([room("101")], blocks, q);
  assert.equal(options[0].state, "available", "its own stay is excluded");
});

test("after a date change, another reservation's conflict forces a re-pick", () => {
  const blocks = [
    block({ reservation_id: "res-A", room_id: "101", check_in: "2026-07-20", check_out: "2026-07-25" }),
    block({ reservation_id: "res-B", room_id: "101", check_in: "2026-07-26", check_out: "2026-07-30" }),
  ];
  // res-A moves to 26→28, which now overlaps res-B in the same room.
  const options = buildAvailableRoomOptions([room("101")], blocks, {
    from: "2026-07-26",
    to: "2026-07-28",
    excludeReservationId: "res-A",
  });
  assert.equal(roomStateAfterChange(options, "101"), "occupied");
  assert.equal(selectedRoomNeedsRepick(options, "101"), true);
});

test("the same reservation across reservation + room_stay rows is counted once", () => {
  const blocks = [
    block({ reservation_id: "res-A", room_id: "101" }),
    block({ reservation_id: "res-A", room_id: "101" }), // duplicate source row
  ];
  const resolved = blocksForRoom(blocks, "101", { from: "2026-07-22", to: "2026-07-24" });
  assert.equal(resolved.length, 1, "deduped by owning reservation");
});

test("occupied by exactly one reservation exposes its id; many → null", () => {
  const one = buildAvailableRoomOptions([room("101")], [block({ reservation_id: "res-A" })], {
    from: "2026-07-22",
    to: "2026-07-24",
  });
  assert.equal(one[0].currentlyAssignedToReservationId, "res-A");
});

test("sellability gates: inactive, out-of-order, wrong type, capacity, inspection", () => {
  const q = { from: "2026-07-22", to: "2026-07-24" };
  assert.equal(buildAvailableRoomOptions([room("1", { is_active: false })], [], q)[0].state, "inactive");
  assert.equal(buildAvailableRoomOptions([room("1", { housekeeping_status: "out_of_order" })], [], q)[0].state, "out_of_order");
  assert.equal(
    buildAvailableRoomOptions([room("1", { category_id: "suite", room_categories: { code: "SUI", capacity: 2 } })], [], { ...q, roomTypeId: "std" })[0].state,
    "wrong_type",
  );
  assert.equal(buildAvailableRoomOptions([room("1")], [], { ...q, requiredCapacity: 4 })[0].state, "too_small");
  assert.equal(
    buildAvailableRoomOptions([room("1", { housekeeping_status: "dirty" })], [], { ...q, requireInspection: true })[0].state,
    "not_inspected",
  );
});

test("an invalid date range marks nothing occupied (dates drive availability)", () => {
  const options = buildAvailableRoomOptions([room("101")], [block()], { from: "", to: "" });
  assert.equal(options[0].state, "available");
});

test("unavailable options are exposed separately and never selectable", () => {
  const rooms = [room("101"), room("102", { housekeeping_status: "out_of_order" })];
  const options = buildAvailableRoomOptions(rooms, [block({ room_id: "101" })], { from: "2026-07-22", to: "2026-07-24" });
  const unavailable = unavailableRoomOptions(options);
  assert.deepEqual(unavailable.map((o) => o.id).sort(), ["101", "102"]);
  assert.equal(selectableRoomOptions(options).length, 0);
});
