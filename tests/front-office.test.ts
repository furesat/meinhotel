import test from "node:test";
import assert from "node:assert/strict";
import { calculateDashboard, isBlockingOn, overlapsStay, type FrontOfficeReservation, type FrontOfficeRoom } from "../lib/front-office/metrics";
import { buildHkRooms, type HkReservationInput, type HkRoomInput } from "../lib/housekeeping/room-state";
import { getTodayInTimeZone } from "../lib/dates";
import { readFileSync } from "node:fs";

const rooms: FrontOfficeRoom[] = Array.from({ length: 7 }, (_, index) => ({
  id: `room-${index + 1}`,
  number: `${101 + index}`,
  floor: "1",
  housekeeping_status: index === 6 ? "out_of_order" : "clean",
  room_categories: null,
}));

function reservation(id: string, room_id: string, status: FrontOfficeReservation["status"], check_in = "2026-06-19", check_out = "2026-06-22", adults = 1, children = 0): FrontOfficeReservation {
  return { id, room_id, primary_guest_id: `guest-${id}`, status, check_in, check_out, adults, children, notes: null, rooms: null, guests: null };
}

test("dashboard occupancy and empty rooms use the same sellable-room base", () => {
  const metrics = calculateDashboard(rooms, [reservation("a", "room-1", "checked_in"), reservation("b", "room-2", "checked_in")], "2026-06-20");
  assert.equal(metrics.sellableRooms, 6);
  assert.equal(metrics.occupancyPercent, 33);
  assert.equal(metrics.availableRooms.length, 4);
});

test("housekeeping derives each occupied room guest from that room's own in-house reservation", () => {
  const hkRooms: HkRoomInput[] = [
    { id: "101", number: "101", floor: "1", housekeeping_status: "clean", room_categories: null },
    { id: "312", number: "312", floor: "3", housekeeping_status: "dirty", room_categories: null },
  ];
  const stays: HkReservationInput[] = [
    { room_id: "101", status: "checked_in", check_in: "2026-06-19", check_out: "2026-06-22", guests: { first_name: "Ayşe", last_name: "Yılmaz" } },
    { room_id: "312", status: "checked_in", check_in: "2026-06-19", check_out: "2026-06-22", guests: { first_name: "Mehmet", last_name: "Demir" } },
  ];
  const built = buildHkRooms(hkRooms, stays, "2026-06-20");
  assert.equal(built.find((room) => room.number === "101")?.state.currentGuest, "Ayşe Yılmaz");
  assert.equal(built.find((room) => room.number === "312")?.state.currentGuest, "Mehmet Demir");
  assert.notEqual(built[0].state.currentGuest, built[1].state.currentGuest);
});

test("checkout date is exclusive for occupancy and overlap semantics", () => {
  const stay = reservation("same-day", "room-1", "checked_in", "2026-06-19", "2026-06-20");
  assert.equal(isBlockingOn(stay, "2026-06-19"), true);
  assert.equal(isBlockingOn(stay, "2026-06-20"), false);
  assert.equal(overlapsStay(stay, "2026-06-20", "2026-06-21"), false);
});

test("hotel timezone day can differ from UTC around midnight", () => {
  const instant = new Date("2026-06-19T22:30:00.000Z");
  assert.equal(getTodayInTimeZone("Europe/Vienna", instant), "2026-06-20");
  assert.equal(getTodayInTimeZone("UTC", instant), "2026-06-19");
});

test("reservation migrations enforce RLS and database-level double booking protection", () => {
  const phase2 = readFileSync("supabase/migrations/202606190002_phase_2_inventory_guests.sql", "utf8");
  const phase3 = readFileSync("supabase/migrations/202606190003_phase_3_reservations_core.sql", "utf8");
  for (const table of ["room_categories", "rooms", "guests"]) assert.match(phase2, new RegExp(`alter table public\\.${table} enable row level security`));
  for (const table of ["reservations", "reservation_guests"]) assert.match(phase3, new RegExp(`alter table public\\.${table} enable row level security`));
  assert.match(phase3, /exclude using gist \([\s\S]*room_id with =[\s\S]*daterange\(check_in, check_out, '\[\)'\) with &&[\s\S]*\)/);
  assert.match(phase3, /where \(status in \('confirmed', 'checked_in'\)\)/);
});
