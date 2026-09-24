/* eslint-disable @typescript-eslint/no-explicit-any */
import "server-only";

// Housekeeping day loader: rooms with their operational state, today's task
// rows and the hotel's member directory (for the attendant picker).

import { buildHkRooms, type HkReservationInput, type HkRoom, type HkRoomInput } from "@/lib/housekeeping/room-state";

export type HkAssignmentRow = {
  id: string;
  room_id: string;
  assignee_user_id: string | null;
  task_type: string;
  status: string;
  notes: string | null;
  started_at: string | null;
  completed_at: string | null;
};

export type HkMember = { user_id: string; role: string; email: string };

export function isMissingAssignmentsTable(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  return error.code === "42P01" || error.code === "PGRST205" || /housekeeping_assignments/.test(error.message ?? "");
}

export async function loadHkRooms(supabase: any, hotelId: string, today: string): Promise<HkRoom[]> {
  const [roomsResult, reservationsResult] = await Promise.all([
    supabase.from("rooms").select("id, number, floor, housekeeping_status, room_categories(id, name, code)").eq("hotel_id", hotelId).order("number"),
    supabase
      .from("reservations")
      .select("room_id, status, check_in, check_out, guests(first_name, last_name)")
      .eq("hotel_id", hotelId)
      .in("status", ["confirmed", "checked_in"])
      .gte("check_out", today)
      .lte("check_in", today)
      .limit(2000),
  ]);
  return buildHkRooms((roomsResult.data ?? []) as HkRoomInput[], (reservationsResult.data ?? []) as HkReservationInput[], today);
}

export async function loadHkAssignments(
  supabase: any,
  hotelId: string,
  workDate: string,
): Promise<{ available: boolean; rows: HkAssignmentRow[] }> {
  const { data, error } = await (supabase.from("housekeeping_assignments" as never) as any)
    .select("id, room_id, assignee_user_id, task_type, status, notes, started_at, completed_at")
    .eq("hotel_id", hotelId)
    .eq("work_date", workDate)
    .limit(2000);
  if (error) return { available: !isMissingAssignmentsTable(error), rows: [] };
  return { available: true, rows: (data ?? []) as HkAssignmentRow[] };
}

/** Members with their e-mail (hotel_member_directory); [] before the migration. */
export async function loadHkMembers(supabase: any, hotelId: string): Promise<HkMember[]> {
  const { data, error } = await supabase.rpc("hotel_member_directory", { p_hotel_id: hotelId });
  if (error) return [];
  return ((data ?? []) as any[]).map((m) => ({ user_id: m.user_id, role: m.role, email: m.email ?? "" }));
}
