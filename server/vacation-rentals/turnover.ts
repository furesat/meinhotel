/* eslint-disable @typescript-eslint/no-explicit-any */
import "server-only";

// Turnover planner I/O: which apartments (rooms bound to an Objekt) have a
// departure in the next two weeks, and the housekeeping_assignments rows that
// carry those cleaning jobs. Pure logic lives in lib/vacation-rentals/turnover.

import { addDays } from "@/lib/vacation-rentals/portfolio";
import { planTurnovers, staleTurnoverTasks, turnoverRange, turnoverRows, type ExistingTurnoverTask, type TurnoverJob } from "@/lib/vacation-rentals/turnover";
import { loadOccupancy, type VrProperty } from "@/server/vacation-rentals/portfolio";

export type TurnoverTask = ExistingTurnoverTask & { assignee_user_id: string | null; completed_at: string | null };
export type TurnoverUnit = { id: string; number: string; propertyId: string };

function isMissingColumn(error: { code?: string; message?: string } | null | undefined): boolean {
  return !!error && (error.code === "42703" || error.code === "PGRST204" || /column .* does not exist|schema cache/i.test(error.message ?? ""));
}

export async function loadTurnovers(supabase: any, hotelId: string, today: string) {
  const { from, to } = turnoverRange(today);
  const [propertiesRes, roomsRes, occupancy, tasksRes] = await Promise.all([
    supabase.from("vr_properties").select("*").eq("hotel_id", hotelId).eq("is_active", true).order("name"),
    supabase.from("rooms").select("id, number, vr_property_id, is_active").eq("hotel_id", hotelId).not("vr_property_id", "is", null).order("number"),
    // Look 60 days past the window so every job knows its next arrival.
    loadOccupancy(supabase, hotelId, addDays(from, -1), addDays(to, 60)),
    supabase
      .from("housekeeping_assignments")
      .select("id, room_id, work_date, status, source, assignee_user_id, completed_at")
      .eq("hotel_id", hotelId)
      .gte("work_date", from)
      .lte("work_date", to)
      .limit(2000),
  ]);
  const properties = (propertiesRes.error ? [] : propertiesRes.data ?? []) as VrProperty[];
  const propertyIds = new Set(properties.map((p) => p.id));
  const units: TurnoverUnit[] = ((roomsRes.error ? [] : roomsRes.data ?? []) as any[])
    .filter((r) => r.is_active !== false && propertyIds.has(r.vr_property_id))
    .map((r) => ({ id: r.id, number: r.number, propertyId: r.vr_property_id }));
  const unitIds = new Set(units.map((u) => u.id));
  const jobs = planTurnovers(occupancy.filter((o) => unitIds.has(o.roomId)), from, to);
  const tasks = (tasksRes.error ? [] : tasksRes.data ?? []) as TurnoverTask[];
  return { available: !propertiesRes.error && !roomsRes.error && !isMissingColumn(tasksRes.error), from, to, properties, units, jobs, tasks };
}

/**
 * Create the missing cleaning jobs (pre-assigned to each Objekt's cleaner) and
 * drop automatically created, not yet started jobs whose departure vanished.
 * Existing jobs are never reassigned or reset.
 */
export async function ensureTurnoverJobs(supabase: any, hotelId: string, today: string, createdBy: string | null) {
  const data = await loadTurnovers(supabase, hotelId, today);
  if (!data.available) return { available: false, created: 0, removed: 0, jobs: data.jobs.length };
  const cleanerByProperty = new Map(data.properties.map((p) => [p.id, p.cleaner_user_id ?? null]));
  const cleanerByRoom = new Map(data.units.map((u) => [u.id, cleanerByProperty.get(u.propertyId) ?? null]));
  const have = new Set(data.tasks.map((t) => `${t.room_id}|${t.work_date}`));
  const missing = data.jobs.filter((j: TurnoverJob) => !have.has(`${j.roomId}|${j.date}`));
  let created = 0;
  if (missing.length) {
    const { error } = await supabase
      .from("housekeeping_assignments")
      .upsert(turnoverRows(hotelId, missing, cleanerByRoom, createdBy), { onConflict: "hotel_id,work_date,room_id", ignoreDuplicates: true });
    if (error) throw new Error(error.message);
    created = missing.length;
  }
  const stale = staleTurnoverTasks(data.tasks, data.jobs, data.from);
  if (stale.length) {
    const { error } = await supabase.from("housekeeping_assignments").delete().eq("hotel_id", hotelId).in("id", stale);
    if (error) throw new Error(error.message);
  }
  return { available: true, created, removed: stale.length, jobs: data.jobs.length };
}

export type ApartmentInfo = { propertyName: string; address: string; accessCode: string | null; checkInTime: string | null };

/** Objekt details for apartment rooms (cleaner needs address + door code). Empty before the migration. */
export async function loadApartmentInfo(supabase: any, hotelId: string, roomIds: string[]): Promise<Map<string, ApartmentInfo>> {
  const out = new Map<string, ApartmentInfo>();
  if (!roomIds.length) return out;
  const { data: rooms, error } = await supabase.from("rooms").select("id, vr_property_id").eq("hotel_id", hotelId).in("id", roomIds).not("vr_property_id", "is", null);
  if (error || !rooms?.length) return out;
  const ids = [...new Set((rooms as any[]).map((r) => r.vr_property_id))];
  const { data: props } = await supabase
    .from("vr_properties")
    .select("id, name, address_line, zip, city, access_code, check_in_time")
    .eq("hotel_id", hotelId)
    .in("id", ids);
  const byId = new Map(((props ?? []) as any[]).map((p) => [p.id, p]));
  for (const r of rooms as any[]) {
    const p = byId.get(r.vr_property_id);
    if (!p) continue;
    out.set(r.id, {
      propertyName: p.name,
      address: [p.address_line, [p.zip, p.city].filter(Boolean).join(" ")].filter(Boolean).join(", "),
      accessCode: p.access_code ?? null,
      checkInTime: p.check_in_time ?? null,
    });
  }
  return out;
}

export type UpcomingTask = { id: string; work_date: string; room_id: string; number: string };

/** The signed-in cleaner's jobs of the next 7 days (after today). */
export async function loadMyUpcomingTasks(supabase: any, hotelId: string, userId: string, today: string): Promise<UpcomingTask[]> {
  const { data, error } = await supabase
    .from("housekeeping_assignments")
    .select("id, work_date, room_id")
    .eq("hotel_id", hotelId)
    .eq("assignee_user_id", userId)
    .gt("work_date", today)
    .lte("work_date", addDays(today, 7))
    .neq("status", "done")
    .order("work_date")
    .limit(100);
  if (error || !data?.length) return [];
  const roomIds = [...new Set((data as any[]).map((t) => t.room_id))];
  const { data: rooms } = await supabase.from("rooms").select("id, number").eq("hotel_id", hotelId).in("id", roomIds);
  const number = new Map(((rooms ?? []) as any[]).map((r) => [r.id, r.number]));
  return (data as any[]).map((t) => ({ id: t.id, work_date: t.work_date, room_id: t.room_id, number: number.get(t.room_id) ?? "—" }));
}
