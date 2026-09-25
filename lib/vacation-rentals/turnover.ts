// Ferienwohnungen turnover cleaning: every departure (own reservation or a
// channel booking imported over iCal) is one cleaning job on the departure day.
// The job knows the next arrival, so a same-day changeover ("back-to-back")
// is flagged urgent and the cleaner sees the time window between the Objekt's
// check-out and check-in times.

import { addDays, type Occupancy } from "@/lib/vacation-rentals/portfolio";

export type TurnoverPriority = "urgent" | "soon" | "normal";

export type TurnoverJob = {
  roomId: string;
  /** Departure day = cleaning day. */
  date: string;
  departing: Occupancy;
  nextArrival: Occupancy | null;
  /** Empty nights between this departure and the next arrival (null = no arrival known). */
  gapNights: number | null;
  priority: TurnoverPriority;
};

function nightsBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/**
 * Cleaning jobs for departures inside [from, to]. One job per apartment and
 * day: a stay that exists twice (PMS reservation + the same booking imported
 * from a channel) or a double booking still needs one clean.
 */
export function planTurnovers(items: readonly Occupancy[], from: string, to: string): TurnoverJob[] {
  const byRoom = new Map<string, Occupancy[]>();
  for (const o of items) byRoom.set(o.roomId, [...(byRoom.get(o.roomId) ?? []), o]);
  const jobs: TurnoverJob[] = [];
  for (const [roomId, list] of byRoom) {
    const sorted = [...list].sort((a, b) => a.start.localeCompare(b.start) || a.id.localeCompare(b.id));
    const seen = new Set<string>();
    for (const o of sorted) {
      if (o.end < from || o.end > to || seen.has(o.end)) continue;
      // Another stay still running over this night: no clean yet (it happens
      // at that stay's departure).
      if (sorted.some((x) => x !== o && x.start < o.end && x.end > o.end)) continue;
      seen.add(o.end);
      const next = sorted.find((x) => x.start >= o.end) ?? null;
      const gap = next ? nightsBetween(o.end, next.start) : null;
      jobs.push({
        roomId,
        date: o.end,
        departing: o,
        nextArrival: next,
        gapNights: gap,
        priority: gap === 0 ? "urgent" : gap === 1 ? "soon" : "normal",
      });
    }
  }
  return jobs.sort((a, b) => a.date.localeCompare(b.date) || priorityRank(a.priority) - priorityRank(b.priority) || a.roomId.localeCompare(b.roomId));
}

function priorityRank(p: TurnoverPriority): number {
  return p === "urgent" ? 0 : p === "soon" ? 1 : 2;
}

const TIME = /^([01]?\d|2[0-3]):([0-5]\d)$/;

function minutes(value: string | null | undefined): number | null {
  const m = TIME.exec((value ?? "").trim());
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

export type CleaningWindow = { from: string; until: string | null; minutes: number | null };

/**
 * When the cleaner can work: from the Objekt's check-out time until its
 * check-in time on a same-day changeover (otherwise open-ended that day).
 */
export function cleaningWindow(job: Pick<TurnoverJob, "gapNights">, checkOut: string | null | undefined, checkIn: string | null | undefined): CleaningWindow {
  const out = minutes(checkOut) ?? 10 * 60;
  const inn = minutes(checkIn) ?? 15 * 60;
  const fmt = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
  if (job.gapNights !== 0) return { from: fmt(out), until: null, minutes: null };
  return { from: fmt(out), until: fmt(inn), minutes: Math.max(0, inn - out) };
}

export type TurnoverRow = {
  hotel_id: string;
  work_date: string;
  room_id: string;
  assignee_user_id: string | null;
  task_type: "departure";
  source: "vr_turnover";
  created_by: string | null;
};

/** housekeeping_assignments rows for the jobs, pre-assigned to each Objekt's default cleaner. */
export function turnoverRows(
  hotelId: string,
  jobs: readonly TurnoverJob[],
  cleanerByRoom: ReadonlyMap<string, string | null>,
  createdBy: string | null,
): TurnoverRow[] {
  return jobs.map((job) => ({
    hotel_id: hotelId,
    work_date: job.date,
    room_id: job.roomId,
    assignee_user_id: cleanerByRoom.get(job.roomId) ?? null,
    task_type: "departure",
    source: "vr_turnover",
    created_by: createdBy,
  }));
}

export type ExistingTurnoverTask = { id: string; room_id: string; work_date: string; status: string; source: string | null };

/**
 * Automatically created jobs that no longer match a departure (the stay was
 * cancelled or moved) and were not started yet — safe to remove.
 */
export function staleTurnoverTasks(existing: readonly ExistingTurnoverTask[], jobs: readonly TurnoverJob[], from: string): string[] {
  const wanted = new Set(jobs.map((j) => `${j.roomId}|${j.date}`));
  return existing
    .filter((t) => t.source === "vr_turnover" && t.status === "pending" && t.work_date >= from && !wanted.has(`${t.room_id}|${t.work_date}`))
    .map((t) => t.id);
}

export const TURNOVER_HORIZON_DAYS = 14;

export function turnoverRange(today: string, days = TURNOVER_HORIZON_DAYS): { from: string; to: string } {
  return { from: today, to: addDays(today, days - 1) };
}
