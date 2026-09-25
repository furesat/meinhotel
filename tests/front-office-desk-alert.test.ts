import assert from "node:assert/strict";
import test from "node:test";
import { stayAlert } from "../lib/front-office/desk";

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
