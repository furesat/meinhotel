import assert from "node:assert/strict";
import test from "node:test";
import { occupiedUntil, stayAlert } from "../lib/front-office/desk";

test("stayAlert: overdue in-house, departure today, arrival today", () => {
  const today = "2026-09-25";
  assert.deepEqual(stayAlert({ status: "checked_in", check_in: "2026-07-31", check_out: "2026-08-15" }, today), { kind: "overdue", days: 41 });
  assert.deepEqual(stayAlert({ status: "checked_in", check_in: "2026-09-20", check_out: "2026-09-25" }, today), { kind: "departs_today" });
  assert.equal(stayAlert({ status: "checked_in", check_in: "2026-09-20", check_out: "2026-09-28" }, today), null);
  assert.deepEqual(stayAlert({ status: "confirmed", check_in: "2026-09-25", check_out: "2026-09-28" }, today), { kind: "arrives_today" });
  assert.equal(stayAlert({ status: "confirmed", check_in: "2026-09-26", check_out: "2026-09-28" }, today), null);
  assert.equal(stayAlert({ status: "checked_out", check_in: "2026-07-31", check_out: "2026-08-15" }, today), null);
});

import { resolveBoardForPlan } from "../lib/front-office/board-plan";

test("resolveBoardForPlan: keep, fill from plan, or reject a mismatch", () => {
  assert.deepEqual(resolveBoardForPlan("bb", null), { ok: true, boardTypeId: "bb" });
  assert.deepEqual(resolveBoardForPlan("", null), { ok: true, boardTypeId: null });
  assert.deepEqual(resolveBoardForPlan(null, "hb"), { ok: true, boardTypeId: "hb" });
  assert.deepEqual(resolveBoardForPlan("hb", "hb"), { ok: true, boardTypeId: "hb" });
  assert.deepEqual(resolveBoardForPlan("bb", "hb"), { ok: false, planBoardTypeId: "hb", boardTypeId: "bb" });
});

test("stayAlert: expected guest past the arrival day is a possible no-show", () => {
  assert.deepEqual(stayAlert({ status: "confirmed", check_in: "2026-09-20", check_out: "2026-09-22" }, "2026-09-25"), { kind: "missed_arrival", days: 5 });
  assert.deepEqual(stayAlert({ status: "confirmed", check_in: "2026-09-24", check_out: "2026-09-28" }, "2026-09-25"), { kind: "missed_arrival", days: 1 });
});

test("occupiedUntil: an overdue in-house stay occupies the room until tomorrow", () => {
  const today = "2026-09-30";
  assert.equal(occupiedUntil({ status: "checked_in", check_out: "2026-09-28" }, today), "2026-10-01");
  // Departing today keeps its own date: same-day turnover stays possible.
  assert.equal(occupiedUntil({ status: "checked_in", check_out: "2026-09-30" }, today), "2026-09-30");
  assert.equal(occupiedUntil({ status: "checked_in", check_out: "2026-10-03" }, today), "2026-10-03");
  assert.equal(occupiedUntil({ status: "confirmed", check_out: "2026-09-28" }, today), "2026-09-28");
});
