import assert from "node:assert/strict";
import test from "node:test";
import type { Occupancy } from "../lib/vacation-rentals/portfolio";
import { cleaningWindow, planTurnovers, staleTurnoverTasks, turnoverRange, turnoverRows } from "../lib/vacation-rentals/turnover";

const occ = (id: string, roomId: string, start: string, end: string, source: Occupancy["source"] = "reservation"): Occupancy => ({ id, roomId, start, end, source, label: id });

test("planTurnovers: one job per departure with next arrival and priority", () => {
  const jobs = planTurnovers(
    [
      occ("a", "r1", "2026-10-01", "2026-10-04"),
      occ("b", "r1", "2026-10-04", "2026-10-06", "channel"), // same-day changeover
      occ("c", "r1", "2026-10-07", "2026-10-09"), // next day after b
      occ("d", "r2", "2026-10-02", "2026-10-05"), // nothing after
    ],
    "2026-10-01",
    "2026-10-14",
  );
  assert.deepEqual(
    jobs.map((j) => [j.roomId, j.date, j.priority, j.nextArrival?.id ?? null, j.gapNights]),
    [
      ["r1", "2026-10-04", "urgent", "b", 0],
      ["r2", "2026-10-05", "normal", null, null],
      ["r1", "2026-10-06", "soon", "c", 1],
      ["r1", "2026-10-09", "normal", null, null],
    ],
  );
});

test("planTurnovers: window bounds, duplicate stay and overlapping stay", () => {
  const jobs = planTurnovers(
    [
      occ("old", "r1", "2026-09-20", "2026-09-30"), // before window
      occ("res", "r1", "2026-10-01", "2026-10-05"),
      occ("chan", "r1", "2026-10-01", "2026-10-05", "channel"), // same stay imported twice → one clean
      occ("long", "r2", "2026-10-01", "2026-10-10"),
      occ("short", "r2", "2026-10-02", "2026-10-04", "channel"), // double booking inside "long": no clean on 04
      occ("late", "r3", "2026-10-10", "2026-10-20"), // departs after window
    ],
    "2026-10-01",
    "2026-10-14",
  );
  assert.deepEqual(jobs.map((j) => [j.roomId, j.date]), [["r1", "2026-10-05"], ["r2", "2026-10-10"]]);
});

test("cleaningWindow: same-day changeover has an end, otherwise open", () => {
  assert.deepEqual(cleaningWindow({ gapNights: 0 }, "10:00", "15:30"), { from: "10:00", until: "15:30", minutes: 330 });
  assert.deepEqual(cleaningWindow({ gapNights: 0 }, null, "bad"), { from: "10:00", until: "15:00", minutes: 300 });
  assert.deepEqual(cleaningWindow({ gapNights: 2 }, "11:00", "16:00"), { from: "11:00", until: null, minutes: null });
  assert.deepEqual(cleaningWindow({ gapNights: null }, "9:30", "16:00").from, "09:30");
});

test("turnoverRows pre-assigns the Objekt cleaner and marks the source", () => {
  const jobs = planTurnovers([occ("a", "r1", "2026-10-01", "2026-10-03"), occ("b", "r2", "2026-10-01", "2026-10-02")], "2026-10-01", "2026-10-14");
  const rows = turnoverRows("h1", jobs, new Map([["r1", "u1"]]), "me");
  assert.deepEqual(
    rows.map((r) => [r.room_id, r.work_date, r.assignee_user_id, r.task_type, r.source, r.created_by, r.hotel_id]),
    [
      ["r2", "2026-10-02", null, "departure", "vr_turnover", "me", "h1"],
      ["r1", "2026-10-03", "u1", "departure", "vr_turnover", "me", "h1"],
    ],
  );
});

test("staleTurnoverTasks removes only automatic, pending, future jobs without a departure", () => {
  const jobs = planTurnovers([occ("a", "r1", "2026-10-01", "2026-10-03")], "2026-10-01", "2026-10-14");
  const stale = staleTurnoverTasks(
    [
      { id: "keep", room_id: "r1", work_date: "2026-10-03", status: "pending", source: "vr_turnover" },
      { id: "cancelled", room_id: "r1", work_date: "2026-10-05", status: "pending", source: "vr_turnover" },
      { id: "started", room_id: "r1", work_date: "2026-10-06", status: "in_progress", source: "vr_turnover" },
      { id: "manual", room_id: "r2", work_date: "2026-10-06", status: "pending", source: null },
      { id: "past", room_id: "r2", work_date: "2026-09-30", status: "pending", source: "vr_turnover" },
    ],
    jobs,
    "2026-10-01",
  );
  assert.deepEqual(stale, ["cancelled"]);
});

test("turnoverRange covers 14 days including today", () => {
  assert.deepEqual(turnoverRange("2026-10-01"), { from: "2026-10-01", to: "2026-10-14" });
});
