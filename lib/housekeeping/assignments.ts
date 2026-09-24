// Housekeeping task planning — which room needs what kind of clean today, and
// a fair split of that work between the room attendants.
//
// Workload is measured in credits (a departure clean is roughly three times a
// stay-over tidy), not in room counts, and an attendant is kept on as few
// floors as possible so they do not walk the whole hotel.

import type { HkRoom } from "@/lib/housekeeping/room-state";

export const HK_TASK_TYPES = ["departure", "stayover", "vacant_dirty", "inspection"] as const;
export type HkTaskType = (typeof HK_TASK_TYPES)[number];

export const HK_TASK_STATUSES = ["pending", "in_progress", "done"] as const;
export type HkTaskStatus = (typeof HK_TASK_STATUSES)[number];

export const HK_TASK_CREDITS: Record<HkTaskType, number> = {
  departure: 3,
  vacant_dirty: 2,
  stayover: 1,
  inspection: 1,
};

export function isHkTaskType(value: unknown): value is HkTaskType {
  return typeof value === "string" && (HK_TASK_TYPES as readonly string[]).includes(value);
}

/**
 * The task a room needs today, or null when it needs nothing. Out-of-order rooms
 * are never scheduled; a departure beats everything else.
 */
export function suggestTask(room: Pick<HkRoom, "status" | "state">): HkTaskType | null {
  if (room.status === "out_of_order") return null;
  if (room.state.departureToday) return "departure";
  if (room.state.occupied) return "stayover";
  if (room.status === "dirty") return "vacant_dirty";
  if (room.status === "clean" && room.state.arrivalToday) return "inspection";
  return null;
}

/** Room housekeeping status once the task is finished. */
export function statusAfterTask(task: HkTaskType): "clean" | "inspected" {
  return task === "inspection" ? "inspected" : "clean";
}

/** Allowed task status moves (start, finish, reopen a mistaken "done"). */
export function canMoveTask(from: string, to: HkTaskStatus): boolean {
  if (from === to) return false;
  if (to === "in_progress") return from === "pending";
  if (to === "done") return from === "pending" || from === "in_progress";
  return from === "done" || from === "in_progress"; // back to pending
}

export type PlannedTask = { roomId: string; roomNumber: string; floor: string | null; taskType: HkTaskType };

/**
 * Distribute the unassigned tasks between `staffIds`. Existing assignments are
 * kept and counted towards each attendant's load. The open tasks are walked in
 * floor / room order and handed out in contiguous runs: each attendant is
 * filled up to a fair share of the day's credits before the next one starts,
 * so everyone gets a compact stretch of corridor instead of rooms all over the
 * hotel.
 */
export function autoAssign(tasks: PlannedTask[], staffIds: string[], existing: ReadonlyMap<string, string> = new Map()): Map<string, string> {
  const result = new Map<string, string>();
  if (!staffIds.length) return result;
  const load = new Map(staffIds.map((id) => [id, 0]));
  const floorOf = (t: PlannedTask) => t.floor ?? "";

  let totalCredits = 0;
  for (const task of tasks) {
    totalCredits += HK_TASK_CREDITS[task.taskType];
    const assignee = existing.get(task.roomId);
    if (!assignee) continue;
    result.set(task.roomId, assignee);
    if (load.has(assignee)) load.set(assignee, load.get(assignee)! + HK_TASK_CREDITS[task.taskType]);
  }
  const fairShare = totalCredits / staffIds.length;

  const open = tasks
    .filter((t) => !existing.has(t.roomId))
    .sort(
      (a, b) =>
        floorOf(a).localeCompare(floorOf(b), undefined, { numeric: true }) ||
        a.roomNumber.localeCompare(b.roomNumber, undefined, { numeric: true }),
    );
  // Attendants with the most spare capacity are filled first.
  const order = [...staffIds].sort((a, b) => load.get(a)! - load.get(b)!);
  let cursor = 0;
  for (const task of open) {
    const credit = HK_TASK_CREDITS[task.taskType];
    // Move on once this attendant would overshoot the fair share by more than
    // half a task (the last attendant takes whatever is left).
    while (cursor < order.length - 1 && load.get(order[cursor])! + credit / 2 > fairShare) cursor += 1;
    const chosen = order[cursor];
    result.set(task.roomId, chosen);
    load.set(chosen, load.get(chosen)! + credit);
  }
  return result;
}

export type AssignmentSummary = { assignee: string | null; total: number; done: number; credits: number };

/** Per-attendant progress for the supervisor view (null = unassigned). */
export function summarizeAssignments(rows: { assignee_user_id: string | null; task_type: string; status: string }[]): AssignmentSummary[] {
  const map = new Map<string | null, AssignmentSummary>();
  for (const row of rows) {
    const key = row.assignee_user_id ?? null;
    const item = map.get(key) ?? { assignee: key, total: 0, done: 0, credits: 0 };
    item.total += 1;
    if (row.status === "done") item.done += 1;
    item.credits += isHkTaskType(row.task_type) ? HK_TASK_CREDITS[row.task_type] : 1;
    map.set(key, item);
  }
  return [...map.values()].sort((a, b) => (a.assignee === null ? 1 : b.assignee === null ? -1 : b.credits - a.credits));
}
