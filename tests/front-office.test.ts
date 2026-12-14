import test from "node:test";
import assert from "node:assert/strict";
import {
  buildRepeatCounts,
  calculateDashboard,
  filterReservations,
  isBlockingOn,
  overlapsStay,
  reservationAccent,
  type FrontOfficeReservation,
  type FrontOfficeRoom,
} from "../lib/front-office/metrics";
import {
  buildHkRooms,
  type HkReservationInput,
  type HkRoomInput,
} from "../lib/housekeeping/room-state";
import { getTodayInTimeZone } from "../lib/dates";
import { readFileSync } from "node:fs";

const rooms: FrontOfficeRoom[] = Array.from({ length: 7 }, (_, index) => ({
  id: `room-${index + 1}`,
  number: `${101 + index}`,
  floor: "1",
  housekeeping_status: index === 6 ? "out_of_order" : "clean",
  room_categories: null,
}));

function reservation(
  id: string,
  room_id: string,
  status: FrontOfficeReservation["status"],
  check_in = "2026-06-19",
  check_out = "2026-06-22",
  adults = 1,
  children = 0,
): FrontOfficeReservation {
  return {
    id,
    room_id,
    primary_guest_id: `guest-${id}`,
    status,
    check_in,
    check_out,
    adults,
    children,
    notes: null,
    rooms: null,
    guests: null,
  };
}

test("dashboard occupancy and empty rooms use the same sellable-room base", () => {
  const metrics = calculateDashboard(
    rooms,
    [
      reservation("a", "room-1", "checked_in"),
      reservation("b", "room-2", "checked_in"),
    ],
    "2026-06-20",
  );
  assert.equal(metrics.sellableRooms, 6);
  assert.equal(metrics.occupancyPercent, 33);
  assert.equal(metrics.availableRooms.length, 4);
});

test("housekeeping derives each occupied room guest from that room's own in-house reservation", () => {
  const hkRooms: HkRoomInput[] = [
    {
      id: "101",
      number: "101",
      floor: "1",
      housekeeping_status: "clean",
      room_categories: null,
    },
    {
      id: "312",
      number: "312",
      floor: "3",
      housekeeping_status: "dirty",
      room_categories: null,
    },
  ];
  const stays: HkReservationInput[] = [
    {
      room_id: "101",
      status: "checked_in",
      check_in: "2026-06-19",
      check_out: "2026-06-22",
      guests: { first_name: "Ayşe", last_name: "Yılmaz" },
    },
    {
      room_id: "312",
      status: "checked_in",
      check_in: "2026-06-19",
      check_out: "2026-06-22",
      guests: { first_name: "Mehmet", last_name: "Demir" },
    },
  ];
  const built = buildHkRooms(hkRooms, stays, "2026-06-20");
  assert.equal(
    built.find((room) => room.number === "101")?.state.currentGuest,
    "Ayşe Yılmaz",
  );
  assert.equal(
    built.find((room) => room.number === "312")?.state.currentGuest,
    "Mehmet Demir",
  );
  assert.notEqual(built[0].state.currentGuest, built[1].state.currentGuest);
});

test("checkout date is exclusive for occupancy and overlap semantics", () => {
  const stay = reservation(
    "same-day",
    "room-1",
    "checked_in",
    "2026-06-19",
    "2026-06-20",
  );
  assert.equal(isBlockingOn(stay, "2026-06-19"), true);
  assert.equal(isBlockingOn(stay, "2026-06-20"), false);
  assert.equal(overlapsStay(stay, "2026-06-20", "2026-06-21"), false);
});

test("hotel timezone day can differ from UTC around midnight", () => {
  const instant = new Date("2026-06-19T22:30:00.000Z");
  assert.equal(getTodayInTimeZone("Europe/Vienna", instant), "2026-06-20");
  assert.equal(getTodayInTimeZone("UTC", instant), "2026-06-19");
});

test("operational front-office tabs derive the right reservations", () => {
  const today = "2026-06-20";
  const list: FrontOfficeReservation[] = [
    reservation("waiting", "room-1", "inquiry", "2026-06-25", "2026-06-27"),
    reservation("arr-expected", "room-2", "confirmed", today, "2026-06-23"),
    reservation("arr-done", "room-3", "checked_in", today, "2026-06-23"),
    reservation("dep-expected", "room-4", "checked_in", "2026-06-18", today),
    reservation("dep-done", "room-5", "checked_out", "2026-06-18", today),
    reservation("future", "room-6", "confirmed", "2026-06-28", "2026-06-30"),
    reservation("cancelled", "room-1", "cancelled", "2026-06-21", "2026-06-22"),
  ];

  assert.deepEqual(
    filterReservations(list, "waiting", today).map((r) => r.id),
    ["waiting"],
  );
  assert.deepEqual(
    filterReservations(list, "expected_arrivals", today).map((r) => r.id),
    ["arr-expected"],
  );
  assert.deepEqual(
    filterReservations(list, "arrived_today", today).map((r) => r.id),
    ["arr-done"],
  );
  assert.deepEqual(
    filterReservations(list, "expected_departures", today).map((r) => r.id),
    ["dep-expected"],
  );
  assert.deepEqual(
    filterReservations(list, "in_house", today).map((r) => r.id),
    ["arr-done", "dep-expected"],
  );
  assert.deepEqual(
    filterReservations(list, "departed_today", today).map((r) => r.id),
    ["dep-done"],
  );
  // "all" excludes cancelled / no-show; "all_with_cancel" keeps everything.
  assert.equal(
    filterReservations(list, "all", today).some((r) => r.id === "cancelled"),
    false,
  );
  assert.equal(
    filterReservations(list, "all_with_cancel", today).length,
    list.length,
  );
});

test("created_today tab matches the hotel-day of created_at", () => {
  const today = "2026-06-20";
  const made = {
    ...reservation("made", "room-1", "confirmed"),
    created_at: "2026-06-20T08:15:00.000Z",
  };
  const old = {
    ...reservation("old", "room-2", "confirmed"),
    created_at: "2026-06-12T08:15:00.000Z",
  };
  assert.deepEqual(
    filterReservations([made, old], "created_today", today).map((r) => r.id),
    ["made"],
  );
});

test("colour accent: VIP is green, repeat guests turn yellow, blacklist darkens the name", () => {
  const vip = reservation("vip", "room-1", "confirmed");
  vip.guests = {
    id: "g-vip",
    first_name: "V",
    last_name: "IP",
    email: null,
    phone: null,
    vip: true,
  };
  const repeatA = reservation("r1", "room-2", "confirmed");
  const repeatB = reservation("r2", "room-3", "confirmed");
  repeatA.primary_guest_id = repeatB.primary_guest_id = "shared-guest";
  const flagged = reservation("flag", "room-4", "confirmed");
  flagged.guests = {
    id: "g-flag",
    first_name: "B",
    last_name: "L",
    email: null,
    phone: null,
    blacklist: true,
  };

  const counts = buildRepeatCounts([vip, repeatA, repeatB, flagged]);
  assert.equal(reservationAccent(vip, counts).reason, "vip");
  assert.match(reservationAccent(vip, counts).rowClass, /emerald/);
  assert.equal(reservationAccent(repeatA, counts).reason, "repeat");
  assert.match(reservationAccent(repeatA, counts).rowClass, /amber/);
  assert.match(reservationAccent(flagged, counts).guestNameClass, /slate-900/);
});

test("reservation migrations enforce RLS and database-level double booking protection", () => {
  const phase2 = readFileSync(
    "supabase/migrations/202606190002_phase_2_inventory_guests.sql",
    "utf8",
  );
  const phase3 = readFileSync(
    "supabase/migrations/202606190003_phase_3_reservations_core.sql",
    "utf8",
  );
  for (const table of ["room_categories", "rooms", "guests"])
    assert.match(
      phase2,
      new RegExp(`alter table public\\.${table} enable row level security`),
    );
  for (const table of ["reservations", "reservation_guests"])
    assert.match(
      phase3,
      new RegExp(`alter table public\\.${table} enable row level security`),
    );
  assert.match(
    phase3,
    /exclude using gist \([\s\S]*room_id with =[\s\S]*daterange\(check_in, check_out, '\[\)'\) with &&[\s\S]*\)/,
  );
  assert.match(phase3, /where \(status in \('confirmed', 'checked_in'\)\)/);
});

test("dashboard counts only unique assigned sellable rooms in occupancy", () => {
  const list = [
    reservation("a", "room-1", "confirmed"),
    reservation("duplicate", "room-1", "confirmed"),
    { ...reservation("floating", "room-2", "confirmed"), room_id: null },
    reservation("ooo", "room-7", "confirmed"),
    reservation("unknown", "unknown", "confirmed"),
  ];
  const metrics = calculateDashboard(rooms, list, "2026-06-20");
  assert.equal(metrics.occupancyPercent, 17);
  assert.equal(metrics.availableRooms.length, 5);
  assert.equal(metrics.occupiedTonight.length, 5);
});

test("housekeeping physical occupancy persists until checkout including overdue guests", () => {
  const room: HkRoomInput = { id: "101", number: "101", floor: "1", housekeeping_status: "clean", room_categories: null };
  const stay: HkReservationInput = { room_id: "101", status: "checked_in", check_in: "2026-06-19", check_out: "2026-06-20", guests: { first_name: "Guest", last_name: "One" } };
  assert.equal(buildHkRooms([room], [stay], "2026-06-20")[0].state.occupied, true);
  assert.equal(buildHkRooms([room], [stay], "2026-06-21")[0].state.occupied, true);
  assert.equal(buildHkRooms([room], [{ ...stay, status: "checked_out" }], "2026-06-21")[0].state.occupied, false);
  assert.equal(buildHkRooms([room], [{ ...stay, room_id: null }], "2026-06-21")[0].state.occupied, false);
});
