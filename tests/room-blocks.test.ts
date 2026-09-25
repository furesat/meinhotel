import test from "node:test";
import assert from "node:assert/strict";
import {
  blockOverlaps,
  blockedRoomIds,
  outOfOrderRangesByRoom,
  outOfOrderRoomIdsOn,
  currentOrNextBlock,
  validateRoomBlock,
  type RoomBlock,
} from "../lib/housekeeping/room-blocks";
import { buildAriSnapshot } from "../lib/google-hotels/ari";
import { buildForecast } from "../lib/reports/manager";
import { buildAvailableRoomOptions } from "../lib/front-office/room-availability";
import { DEFAULT_NIGHT_AUDIT_POLICY } from "../lib/night-audit/policy";
import { planNightAudit } from "../lib/night-audit/plan";

const blocks: RoomBlock[] = [
  { id: "b1", room_id: "r1", start_date: "2026-10-01", end_date: "2026-10-05", kind: "out_of_order", reason: "bath" },
  { id: "b2", room_id: "r2", start_date: "2026-10-03", end_date: "2026-10-04", kind: "out_of_service", reason: "paint" },
  { id: "b3", room_id: "r3", start_date: "2026-10-01", end_date: "2026-10-10", kind: "out_of_order", reason: "x", released_at: "2026-09-30T10:00:00Z" },
];

test("blocks use the stay convention [start, end)", () => {
  assert.equal(blockOverlaps(blocks[0], "2026-09-28", "2026-10-01"), false);
  assert.equal(blockOverlaps(blocks[0], "2026-10-04", "2026-10-06"), true);
  assert.equal(blockOverlaps(blocks[0], "2026-10-05", "2026-10-06"), false);
});

test("both kinds stop assignment; released blocks never count", () => {
  assert.deepEqual([...blockedRoomIds(blocks, "2026-10-01", "2026-10-10")].sort(), ["r1", "r2"]);
  assert.deepEqual([...outOfOrderRoomIdsOn(blocks, "2026-10-03")], ["r1"]);
  assert.deepEqual([...outOfOrderRoomIdsOn(blocks, "2026-10-05")], []);
  assert.deepEqual([...outOfOrderRangesByRoom(blocks).keys()], ["r1"]);
});

test("validation", () => {
  const ok = { roomId: "r1", startDate: "2026-10-01", endDate: "2026-10-03", kind: "out_of_order", reason: "bath" };
  const today = "2026-09-24";
  assert.equal(validateRoomBlock(ok, today), null);
  assert.equal(validateRoomBlock({ ...ok, roomId: "" }, today), "room_required");
  assert.equal(validateRoomBlock({ ...ok, endDate: "2026-10-01" }, today), "dates_invalid");
  assert.equal(validateRoomBlock({ ...ok, startDate: "2026-09-01", endDate: "2026-09-24" }, today), "in_past");
  assert.equal(validateRoomBlock({ ...ok, startDate: "2026-09-20" }, today), null, "a block already running is fine");
  assert.equal(validateRoomBlock({ ...ok, kind: "x" }, today), "kind_invalid");
  assert.equal(validateRoomBlock({ ...ok, reason: "  " }, today), "reason_required");
  assert.equal(validateRoomBlock({ ...ok, endDate: "2027-12-01" }, today), "too_long");
});

test("ARI / booking engine inventory drops a blocked room only on its nights", () => {
  const snapshot = buildAriSnapshot({
    roomType: { id: "rt", name: "Double", categoryIds: ["c"] },
    ratePlanId: "rp",
    start: "2026-10-04",
    endExclusive: "2026-10-07",
    rooms: [
      { id: "r1", categoryId: "c", blockedRanges: outOfOrderRangesByRoom(blocks).get("r1") },
      { id: "r9", categoryId: "c" },
    ],
    reservations: [],
    rateRows: [],
  });
  assert.deepEqual(snapshot.days.map((d) => d.available), [1, 2, 2]);
});

test("PMS room selector reports a blocked room as maintenance_block", () => {
  const blocked = blockedRoomIds(blocks, "2026-10-02", "2026-10-03");
  const options = buildAvailableRoomOptions(
    [
      { id: "r1", number: "101", is_active: true, housekeeping_status: "clean", maintenance_blocked: blocked.has("r1") },
      { id: "r4", number: "104", is_active: true, housekeeping_status: "clean", maintenance_blocked: blocked.has("r4") },
    ],
    [],
    { from: "2026-10-02", to: "2026-10-03" },
  );
  assert.equal(options.find((o) => o.id === "r1")?.state, "maintenance_block");
  assert.equal(options.find((o) => o.id === "r4")?.state, "available");
});

test("night audit and forecast take blocked rooms out of sellable inventory", () => {
  const plan = planNightAudit({
    businessDate: "2026-10-02",
    calendarToday: "2026-10-02",
    currency: "EUR",
    policy: DEFAULT_NIGHT_AUDIT_POLICY,
    reservations: [],
    nightPrices: [],
    rooms: [
      { id: "r1", number: "101", housekeeping_status: "clean" },
      { id: "r2", number: "102", housekeeping_status: "clean" },
    ],
    openPosChecks: 0,
    blockedRoomIds: [...outOfOrderRoomIdsOn(blocks, "2026-10-02")],
  });
  assert.equal(plan.stats.outOfOrderRooms, 1);
  assert.equal(plan.stats.sellableRooms, 1);

  const rows = buildForecast({
    start: "2026-10-04",
    days: 2,
    sellableRooms: 2,
    currency: "EUR",
    reservations: [{ id: "x", status: "confirmed", check_in: "2026-10-04", check_out: "2026-10-06" }],
    nightPrices: [],
    blockedRoomsOn: (date) => outOfOrderRoomIdsOn(blocks, date).size,
  });
  assert.deepEqual(rows.map((r) => [r.sellableRooms, r.occupancyPct]), [[1, 100], [2, 50]]);
});

test("migration extends the single conflict check and keeps the tenancy guards", async () => {
  const { readFileSync } = await import("node:fs");
  const sql = readFileSync("supabase/migrations/20260924130000_room_blocks.sql", "utf8");
  assert.match(sql, /create or replace function public\.pms_room_has_conflict/);
  assert.match(sql, /from public\.room_blocks b[\s\S]*b\.released_at is null/);
  assert.match(sql, /foreign key \(hotel_id, room_id\) references public\.rooms\(hotel_id, id\)/);
  assert.doesNotMatch(sql, /set null \(/i);
});

test("the atomic public booking recheck keeps its guarantees and now counts blocks per night", async () => {
  const { readFileSync } = await import("node:fs");
  const original = readFileSync("supabase/migrations/202607170001_booking_inventory_and_atomic_public_booking.sql", "utf8");
  const sql = readFileSync("supabase/migrations/20260925130000_public_booking_room_blocks.sql", "utf8");
  // Same signature as the original (create or replace, never a second overload).
  const signature = (text: string) => text.slice(text.indexOf("create or replace function public.create_public_booking("), text.indexOf("returns uuid"));
  assert.equal(signature(sql), signature(original));
  for (const guard of [/pg_advisory_xact_lock/, /invalid_room_type/, /invalid_rate_plan/, /insert into public\.guests/, /insert into public\.reservations/]) {
    assert.match(sql, guard);
  }
  assert.match(sql, /to_regclass\('public\.room_blocks'\)/, "degrades when room_blocks is not migrated yet");
  assert.match(sql, /b\.released_at is null[\s\S]*b\.kind = 'out_of_order'[\s\S]*b\.start_date <= gs::date[\s\S]*b\.end_date > gs::date/);
  assert.equal((sql.match(/booking_sold_out/g) ?? []).length, 2);
});

test("room rack shows the block covering today, else the next one", () => {
  const list: RoomBlock[] = [
    { id: "late", room_id: "r1", start_date: "2026-11-01", end_date: "2026-11-03", kind: "out_of_order", reason: "b" },
    { id: "now", room_id: "r1", start_date: "2026-10-01", end_date: "2026-10-05", kind: "out_of_service", reason: "a" },
    { id: "done", room_id: "r1", start_date: "2026-09-01", end_date: "2026-09-10", kind: "out_of_order", reason: "c" },
    { id: "released", room_id: "r2", start_date: "2026-10-01", end_date: "2026-10-05", kind: "out_of_order", reason: "d", released_at: "x" },
  ];
  assert.equal(currentOrNextBlock(list, "r1", "2026-10-02")?.id, "now");
  assert.equal(currentOrNextBlock(list, "r1", "2026-10-05")?.id, "late");
  assert.equal(currentOrNextBlock(list, "r1", "2026-09-20")?.id, "now");
  assert.equal(currentOrNextBlock(list, "r2", "2026-10-02"), null);
  assert.equal(currentOrNextBlock(list, "r1", "2026-11-03"), null);
});
