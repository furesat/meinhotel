/* eslint-disable @typescript-eslint/no-explicit-any */
"use server";

// Housekeeping task assignment. Supervisors (housekeeping.assign) distribute
// the day's rooms; attendants (room.update_housekeeping) move their own tasks
// pending → in progress → done, and "done" sets the room's housekeeping status
// through the existing column-safe RPC.

import { revalidatePath } from "next/cache";
import { getCurrentMembership, requireUser } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/permissions";
import { requireHotelPermission } from "@/lib/auth/require-permission";
import { appErrorMessage, isAppError } from "@/lib/app-errors";
import { hotelToday } from "@/lib/front-office/metrics";
import { autoAssign, canMoveTask, HK_TASK_STATUSES, isHkTaskType, statusAfterTask, suggestTask, type HkTaskStatus } from "@/lib/housekeeping/assignments";
import { hkTaskStrings } from "@/lib/housekeeping/assignments-i18n";
import { getAppLanguage } from "@/lib/i18n";
import { createClient } from "@/lib/supabase/server";
import { actionError, actionNotice, formString, safeRedirectPath } from "@/server/actions/helpers";
import { isMissingAssignmentsTable, loadHkAssignments, loadHkMembers, loadHkRooms } from "@/server/housekeeping/tasks";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function context(formData: FormData, permission: "housekeeping.assign" | "room.update_housekeeping") {
  const returnTo = safeRedirectPath(formString(formData, "return_to"), "/housekeeping");
  const user = await requireUser();
  const membership = await getCurrentMembership(user.id);
  if (!membership) actionError(returnTo, "Create a hotel first.");
  const hotel = membership.hotel;
  try {
    await requireHotelPermission(hotel.id, permission);
  } catch (error) {
    if (isAppError(error)) actionError(returnTo, appErrorMessage(error.code));
    throw error;
  }
  const t = hkTaskStrings[await getAppLanguage()];
  const supabase = await createClient();
  return { returnTo, user, role: membership.role, hotel, t, supabase, db: supabase as any, today: hotelToday(hotel.timezone) };
}

function revalidateHk() {
  for (const p of ["/housekeeping", "/housekeeping/my", "/room-rack", "/reception", "/dashboard"]) revalidatePath(p);
}

/** Save the supervisor's picks: one row per listed room (assignee may be empty). */
export async function saveHousekeepingAssignments(formData: FormData) {
  const { returnTo, user, hotel, t, supabase, db, today } = await context(formData, "housekeeping.assign");
  const members = new Set((await loadHkMembers(supabase, hotel.id)).map((m) => m.user_id));
  const roomIds = formData.getAll("hk_room_id").map(String).filter((id) => UUID.test(id));
  const rows = roomIds.map((roomId) => {
    const assignee = formString(formData, `assignee:${roomId}`);
    const task = formString(formData, `task:${roomId}`);
    return {
      hotel_id: hotel.id,
      work_date: today,
      room_id: roomId,
      // Only real members of this hotel can be assigned.
      assignee_user_id: assignee && members.has(assignee) ? assignee : null,
      task_type: isHkTaskType(task) ? task : "departure",
      created_by: user.id,
    };
  });
  if (rows.length) {
    const { error } = await db.from("housekeeping_assignments").upsert(rows, { onConflict: "hotel_id,work_date,room_id" });
    if (error) actionError(returnTo, isMissingAssignmentsTable(error) ? t.errors.unavailable : t.errors.saveFailed);
  }
  revalidateHk();
  actionNotice(returnTo, t.saved);
}

/** Fair split of today's unassigned rooms between the housekeeping-role members. */
export async function autoAssignHousekeeping(formData: FormData) {
  const { returnTo, user, hotel, t, supabase, db, today } = await context(formData, "housekeeping.assign");
  const [rooms, assignments, members] = await Promise.all([
    loadHkRooms(supabase, hotel.id, today),
    loadHkAssignments(supabase, hotel.id, today),
    loadHkMembers(supabase, hotel.id),
  ]);
  if (!assignments.available) actionError(returnTo, t.errors.unavailable);
  const staff = members.filter((m) => m.role === "housekeeping").map((m) => m.user_id);
  if (!staff.length) actionError(returnTo, t.errors.noStaff);

  const byRoom = new Map(assignments.rows.map((row) => [row.room_id, row]));
  const tasks = rooms.flatMap((room) => {
    const existing = byRoom.get(room.id);
    const taskType = existing && isHkTaskType(existing.task_type) ? existing.task_type : suggestTask(room);
    return taskType ? [{ roomId: room.id, roomNumber: room.number, floor: room.floor, taskType }] : [];
  });
  const existingAssignees = new Map(
    assignments.rows.filter((row) => row.assignee_user_id).map((row) => [row.room_id, row.assignee_user_id as string]),
  );
  const plan = autoAssign(tasks, staff, existingAssignees);
  const rows = tasks
    .filter((task) => !existingAssignees.has(task.roomId))
    .map((task) => ({
      hotel_id: hotel.id,
      work_date: today,
      room_id: task.roomId,
      assignee_user_id: plan.get(task.roomId) ?? null,
      task_type: task.taskType,
      created_by: user.id,
    }));
  if (rows.length) {
    const { error } = await db.from("housekeeping_assignments").upsert(rows, { onConflict: "hotel_id,work_date,room_id" });
    if (error) actionError(returnTo, t.errors.saveFailed);
  }
  revalidateHk();
  actionNotice(returnTo, t.autoAssigned.replace("{n}", String(rows.length)));
}

/** Attendant (or supervisor) moves a task; "done" updates the room status. */
export async function updateHousekeepingTask(formData: FormData) {
  const { returnTo, user, role, hotel, t, db } = await context(formData, "room.update_housekeeping");
  const id = formString(formData, "id");
  const target = formString(formData, "status") as HkTaskStatus;
  if (!UUID.test(id) || !(HK_TASK_STATUSES as readonly string[]).includes(target)) actionError(returnTo, t.errors.invalidMove);

  const { data: task, error } = await db
    .from("housekeeping_assignments")
    .select("id, room_id, assignee_user_id, task_type, status")
    .eq("hotel_id", hotel.id)
    .eq("id", id)
    .maybeSingle();
  if (error || !task) actionError(returnTo, isMissingAssignmentsTable(error) ? t.errors.unavailable : t.errors.saveFailed);
  // An attendant without assignment rights works only their own rooms.
  if (!hasPermission(role, "housekeeping.assign") && task.assignee_user_id !== user.id) actionError(returnTo, t.errors.notYours);
  if (!canMoveTask(task.status, target)) actionError(returnTo, t.errors.invalidMove);

  const now = new Date().toISOString();
  const patch =
    target === "in_progress"
      ? { status: target, started_at: now }
      : target === "done"
        ? { status: target, completed_at: now, completed_by: user.id }
        : { status: target, completed_at: null, completed_by: null };

  if (target === "done" && isHkTaskType(task.task_type)) {
    const { error: roomError } = await db.rpc("set_room_housekeeping_status", {
      p_hotel_id: hotel.id,
      p_room_id: task.room_id,
      p_status: statusAfterTask(task.task_type),
    });
    if (roomError) actionError(returnTo, t.errors.saveFailed);
  }
  const { error: updateError } = await db.from("housekeeping_assignments").update(patch).eq("hotel_id", hotel.id).eq("id", id);
  if (updateError) actionError(returnTo, t.errors.saveFailed);
  revalidateHk();
  actionNotice(returnTo, t.updated);
}
