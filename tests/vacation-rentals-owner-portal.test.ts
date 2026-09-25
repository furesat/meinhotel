import assert from "node:assert/strict";
import test from "node:test";
import { OWNER_TOKEN, recentMonths, upcomingStays } from "../lib/vacation-rentals/owner-portal";

test("recentMonths: full months before the current one, newest first", () => {
  assert.deepEqual(recentMonths("2026-02-15", 3), ["2026-01", "2025-12", "2025-11"]);
  assert.equal(recentMonths("2026-09-25").length, 12);
});

test("upcomingStays: anonymous, deduplicated, inside the window", () => {
  const out = upcomingStays(
    [
      { id: "res-1", roomId: "r1", start: "2026-10-01", end: "2026-10-04", source: "reservation", label: "Anna Huber" },
      { id: "blk-1", roomId: "r1", start: "2026-10-01", end: "2026-10-04", source: "channel", label: "Airbnb: Reserved" },
      { id: "res-2", roomId: "r1", start: "2026-09-20", end: "2026-09-25", source: "reservation", label: "past" },
      { id: "blk-2", roomId: "r2", start: "2026-10-10", end: "2026-10-12", source: "channel", label: "Booking" },
      { id: "res-3", roomId: "r2", start: "2027-02-01", end: "2027-02-03", source: "reservation", label: "far" },
    ],
    "2026-09-25",
    "2026-12-24",
  );
  assert.deepEqual(out.get("r1"), [{ start: "2026-10-01", end: "2026-10-04", nights: 3, channel: false }]);
  assert.deepEqual(out.get("r2"), [{ start: "2026-10-10", end: "2026-10-12", nights: 2, channel: true }]);
  assert.ok(!JSON.stringify([...out.values()]).includes("Anna"));
});

test("owner token format", () => {
  assert.ok(OWNER_TOKEN.test("0f".repeat(20)));
  assert.ok(!OWNER_TOKEN.test("0f".repeat(19)));
});
