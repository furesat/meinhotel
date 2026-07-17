import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { buildAriSnapshot, type AriReservation } from "../lib/google-hotels/ari";

// Availability rules shared by the Booking Engine and Google ARI. A blocking
// reservation consumes exactly one unit: via its assigned room's category
// (room_id set) or via its allocated room_type_id (floating). Each is counted
// once, so assigning a room later never double-books.

const roomType = { id: "rt1", name: "Deluxe", categoryIds: ["cat1"] };
const rooms = [
  { id: "r1", categoryId: "cat1" },
  { id: "r2", categoryId: "cat1" },
];
const rate = (date: string) => ({
  roomTypeId: "rt1",
  ratePlanId: "rp1",
  date,
  priceCents: 16000,
  currency: "EUR",
  priority: 10,
});
const rateRows = [rate("2026-08-01"), rate("2026-08-02")];

function availability(reservations: AriReservation[]): number[] {
  return buildAriSnapshot({
    roomType,
    ratePlanId: "rp1",
    start: "2026-08-01",
    endExclusive: "2026-08-03",
    rooms,
    reservations,
    rateRows,
  }).days.map((d) => d.available);
}

test("a floating online reservation (no room_id) reduces room-type availability by one", () => {
  const before = availability([]);
  assert.deepEqual(before, [2, 2]);
  const after = availability([
    { roomCategoryId: null, roomTypeId: "rt1", checkIn: "2026-08-01", checkOut: "2026-08-03", status: "confirmed" },
  ]);
  assert.deepEqual(after, [1, 1]); // exactly one unit consumed
});

test("an assigned reservation reduces availability exactly once", () => {
  const after = availability([
    { roomCategoryId: "cat1", roomTypeId: null, checkIn: "2026-08-01", checkOut: "2026-08-03", status: "confirmed" },
  ]);
  assert.deepEqual(after, [1, 1]);
});

test("assigning a physical room later does not reduce inventory twice", () => {
  // After assignment the reservation carries BOTH the room's category and the
  // synced room_type_id. It must still count once (category branch wins).
  const after = availability([
    { roomCategoryId: "cat1", roomTypeId: "rt1", checkIn: "2026-08-01", checkOut: "2026-08-03", status: "confirmed" },
  ]);
  assert.deepEqual(after, [1, 1]);
});

test("cancelling / no-show / checkout releases a floating reservation's inventory", () => {
  for (const status of ["cancelled", "no_show", "checked_out"]) {
    const after = availability([
      { roomCategoryId: null, roomTypeId: "rt1", checkIn: "2026-08-01", checkOut: "2026-08-03", status },
    ]);
    assert.deepEqual(after, [2, 2], `status ${status} must not consume inventory`);
  }
});

test("a floating reservation of another room type does not consume this type", () => {
  const after = availability([
    { roomCategoryId: null, roomTypeId: "rt-other", checkIn: "2026-08-01", checkOut: "2026-08-03", status: "confirmed" },
  ]);
  assert.deepEqual(after, [2, 2]);
});

test("floating + assigned reservations both consume — one unit each, never double", () => {
  const after = availability([
    { roomCategoryId: null, roomTypeId: "rt1", checkIn: "2026-08-01", checkOut: "2026-08-03", status: "confirmed" },
    { roomCategoryId: "cat1", roomTypeId: "rt1", checkIn: "2026-08-01", checkOut: "2026-08-03", status: "checked_in" },
  ]);
  assert.deepEqual(after, [0, 0]); // 2 rooms, 2 reservations → sold out, not negative
});

// The atomic booking + inventory migration must keep its safety guarantees.
const migrationSrc = readFileSync(
  fileURLToPath(new URL("../supabase/migrations/202607170001_booking_inventory_and_atomic_public_booking.sql", import.meta.url)),
  "utf8",
);

test("migration adds the inventory column, backfill and sync trigger", () => {
  assert.match(migrationSrc, /add column if not exists room_type_id uuid/i);
  assert.match(migrationSrc, /reservations_room_type_same_hotel_fk/); // same-hotel FK
  assert.match(migrationSrc, /update public\.reservations[\s\S]*room_categories/i); // backfill
  assert.match(migrationSrc, /create trigger sync_reservation_room_type/i);
});

test("the atomic RPC locks, rechecks, and creates guest + reservation together", () => {
  assert.match(migrationSrc, /function public\.create_public_booking/i);
  assert.match(migrationSrc, /pg_advisory_xact_lock/i); // concurrency guard
  assert.match(migrationSrc, /booking_sold_out/); // recheck rejection
  assert.match(migrationSrc, /insert into public\.guests/i); // guest inside txn (no orphans)
  assert.match(migrationSrc, /insert into public\.reservations/i);
  // Tenant validation: room type + rate plan must belong to the hotel.
  assert.match(migrationSrc, /invalid_room_type/);
  assert.match(migrationSrc, /invalid_rate_plan/);
});
