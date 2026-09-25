// Ferienwohnungen portfolio logic: occupancy per apartment from our own
// reservations plus bookings imported from channels, double-booking detection,
// the Vienna 90-nights-per-year rule, and the iCal sync diff.

import type { IcalBusyRange } from "@/lib/vacation-rentals/ical";

export type Occupancy = {
  id: string;
  roomId: string;
  start: string; // first night
  end: string; // departure (exclusive)
  source: "reservation" | "channel";
  label: string;
};

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Distinct occupied nights of one apartment inside [from, to). Overlaps count once. */
export function occupiedNights(items: readonly Occupancy[], from: string, to: string): number {
  const nights = new Set<string>();
  for (const o of items) {
    const s = o.start > from ? o.start : from;
    const e = o.end < to ? o.end : to;
    for (let d = s; d < e; d = addDays(d, 1)) nights.add(d);
  }
  return nights.size;
}

export type ViennaCap = { used: number; limit: number; remaining: number; level: "ok" | "warn" | "over" };

/** Vienna: max 90 short-term-rental nights per calendar year (since 1 July 2024) unless exempt. */
export function viennaCap(items: readonly Occupancy[], year: number, limit = 90): ViennaCap {
  const used = occupiedNights(items, `${year}-01-01`, `${year + 1}-01-01`);
  const remaining = Math.max(0, limit - used);
  return { used, limit, remaining, level: used > limit ? "over" : used >= limit - 15 ? "warn" : "ok" };
}

export type DoubleBooking = { roomId: string; a: Occupancy; b: Occupancy; firstNight: string };

/** Overlapping occupancies of the same apartment (a channel booking involved) — future ones only. */
export function doubleBookings(items: readonly Occupancy[], today: string): DoubleBooking[] {
  const out: DoubleBooking[] = [];
  const byRoom = new Map<string, Occupancy[]>();
  for (const o of items) byRoom.set(o.roomId, [...(byRoom.get(o.roomId) ?? []), o]);
  for (const [roomId, list] of byRoom) {
    const sorted = [...list].sort((x, y) => x.start.localeCompare(y.start) || x.id.localeCompare(y.id));
    for (let i = 0; i < sorted.length; i += 1) {
      for (let j = i + 1; j < sorted.length; j += 1) {
        const a = sorted[i];
        const b = sorted[j];
        if (b.start >= a.end) break;
        if (a.source !== "channel" && b.source !== "channel") continue;
        if (a.end <= today || b.end <= today) continue;
        out.push({ roomId, a, b, firstNight: b.start > a.start ? b.start : a.start });
      }
    }
  }
  return out;
}

export type UnitStatus = {
  current: Occupancy | null;
  /** The current stay started today. */
  arrivalToday: boolean;
  nextArrival: Occupancy | null;
  nextDeparture: string | null;
  occupancy30: number; // 0..1
};

export function unitStatus(items: readonly Occupancy[], today: string): UnitStatus {
  const sorted = [...items].sort((a, b) => a.start.localeCompare(b.start));
  const current = sorted.find((o) => o.start <= today && o.end > today) ?? null;
  const departures = sorted.map((o) => o.end).filter((d) => d >= today).sort();
  return {
    current,
    arrivalToday: current?.start === today,
    nextArrival: sorted.find((o) => o.start > today) ?? null,
    nextDeparture: departures[0] ?? null,
    occupancy30: occupiedNights(items, today, addDays(today, 30)) / 30,
  };
}

export type ExistingChannelBlock = { id: string; external_uid: string | null; start_date: string; end_date: string };

/**
 * What an iCal sync changes for one feed: new events are inserted, events that
 * vanished (cancelled at the channel) are released, moved events are released
 * and re-inserted. Past stays are left alone — history is not rewritten.
 */
export function planIcalSync(existing: readonly ExistingChannelBlock[], incoming: readonly IcalBusyRange[], today: string) {
  const byUid = new Map(existing.map((b) => [b.external_uid ?? "", b]));
  const seen = new Set<string>();
  const insert: IcalBusyRange[] = [];
  const release: string[] = [];
  for (const event of incoming) {
    if (event.end <= today) continue;
    seen.add(event.uid);
    const current = byUid.get(event.uid);
    if (!current) {
      insert.push(event);
    } else if (current.start_date !== event.start || current.end_date !== event.end) {
      release.push(current.id);
      insert.push(event);
    }
  }
  for (const b of existing) {
    if (b.end_date <= today) continue;
    if (!seen.has(b.external_uid ?? "")) release.push(b.id);
  }
  return { insert, release };
}
