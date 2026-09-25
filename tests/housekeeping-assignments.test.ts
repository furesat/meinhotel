import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  autoAssign,
  canMoveTask,
  HK_TASK_CREDITS,
  statusAfterTask,
  suggestTask,
  summarizeAssignments,
  type PlannedTask,
} from "../lib/housekeeping/assignments";
import { hasPermission } from "../lib/auth/permissions";

const state = (over: Partial<{ occupied: boolean; arrivalToday: boolean; departureToday: boolean }> = {}) => ({
  occupied: false,
  currentGuest: null,
  currentStay: null,
  arrivalToday: false,
  departureToday: false,
  nextArrival: null,
  ...over,
});

test("each room gets the clean it actually needs today", () => {
  assert.equal(suggestTask({ status: "dirty", state: state({ departureToday: true, occupied: true }) }), "departure");
  assert.equal(suggestTask({ status: "clean", state: state({ occupied: true }) }), "stayover");
  assert.equal(suggestTask({ status: "dirty", state: state() }), "vacant_dirty");
  assert.equal(suggestTask({ status: "clean", state: state({ arrivalToday: true }) }), "inspection");
  assert.equal(suggestTask({ status: "clean", state: state() }), null);
  assert.equal(suggestTask({ status: "inspected", state: state({ arrivalToday: true }) }), null);
  assert.equal(suggestTask({ status: "out_of_order", state: state({ departureToday: true }) }), null);
});

test("finishing a task sets the right room status; moves are guarded", () => {
  assert.equal(statusAfterTask("departure"), "clean");
  assert.equal(statusAfterTask("inspection"), "inspected");
  assert.equal(canMoveTask("pending", "in_progress"), true);
  assert.equal(canMoveTask("in_progress", "done"), true);
  assert.equal(canMoveTask("pending", "done"), true);
  assert.equal(canMoveTask("done", "pending"), true, "a mistaken done can be reopened");
  assert.equal(canMoveTask("done", "in_progress"), false);
  assert.equal(canMoveTask("pending", "pending"), false);
});

const t = (roomId: string, floor: string, taskType: PlannedTask["taskType"]): PlannedTask => ({ roomId, roomNumber: roomId, floor, taskType });

test("auto-assign balances credits and keeps attendants on their floors", () => {
  const tasks = [t("101", "1", "departure"), t("102", "1", "departure"), t("103", "1", "stayover"), t("201", "2", "departure"), t("202", "2", "departure"), t("203", "2", "stayover")];
  const plan = autoAssign(tasks, ["ayse", "fatma"]);
  const credits = (who: string) => tasks.filter((x) => plan.get(x.roomId) === who).reduce((s, x) => s + HK_TASK_CREDITS[x.taskType], 0);
  assert.equal(plan.size, 6);
  assert.ok(Math.abs(credits("ayse") - credits("fatma")) <= 3, "loads within one departure of each other");
  const floorsOf = (who: string) => new Set(tasks.filter((x) => plan.get(x.roomId) === who).map((x) => x.floor));
  assert.ok(floorsOf("ayse").size + floorsOf("fatma").size <= 3, "attendants mostly stay on one floor");
});

test("existing assignments are kept and counted", () => {
  const tasks = [t("101", "1", "departure"), t("102", "1", "departure"), t("103", "1", "departure")];
  const plan = autoAssign(tasks, ["ayse", "fatma"], new Map([["101", "ayse"], ["102", "ayse"]]));
  assert.equal(plan.get("101"), "ayse");
  assert.equal(plan.get("102"), "ayse");
  assert.equal(plan.get("103"), "fatma");
  assert.equal(autoAssign(tasks, []).size, 0);
});

test("supervisor summary per attendant", () => {
  const rows = [
    { assignee_user_id: "ayse", task_type: "departure", status: "done" },
    { assignee_user_id: "ayse", task_type: "stayover", status: "pending" },
    { assignee_user_id: null, task_type: "inspection", status: "pending" },
  ];
  assert.deepEqual(summarizeAssignments(rows), [
    { assignee: "ayse", total: 2, done: 1, credits: 4 },
    { assignee: null, total: 1, done: 0, credits: 1 },
  ]);
});

test("assigning is a desk/manager duty; attendants may work their own tasks", () => {
  assert.equal(hasPermission("front_office", "housekeeping.assign"), true);
  assert.equal(hasPermission("manager", "housekeeping.assign"), true);
  assert.equal(hasPermission("housekeeping", "housekeeping.assign"), false);
  assert.equal(hasPermission("housekeeping", "room.update_housekeeping"), true);
});

test("migration: tenant-safe table and a member-only e-mail directory", () => {
  const sql = readFileSync("supabase/migrations/20260925140000_housekeeping_assignments.sql", "utf8");
  assert.match(sql, /foreign key \(hotel_id, room_id\) references public\.rooms\(hotel_id, id\)/);
  assert.match(sql, /unique \(hotel_id, work_date, room_id\)/);
  assert.match(sql, /hotel_member_directory[\s\S]*public\.is_hotel_member\(p_hotel_id\)/);
  assert.match(sql, /revoke all on function public\.hotel_member_directory\(uuid\) from public, anon/);
  assert.doesNotMatch(sql, /set null \(/i);
});
