// Owner portal (pure): which months to offer, and the anonymised upcoming
// occupancy per unit — the owner sees dates, never guests.

import type { Occupancy } from "@/lib/vacation-rentals/portfolio";

export const OWNER_TOKEN = /^[0-9a-f]{40}$/;

/** The last `count` full months before `today`'s month, newest first ("YYYY-MM"). */
export function recentMonths(today: string, count = 12): string[] {
  const out: string[] = [];
  const d = new Date(`${today.slice(0, 7)}-01T00:00:00Z`);
  for (let i = 0; i < count; i += 1) {
    d.setUTCMonth(d.getUTCMonth() - 1);
    out.push(d.toISOString().slice(0, 7));
  }
  return out;
}

export type AnonymousStay = { start: string; end: string; nights: number; channel: boolean };

/**
 * Upcoming stays (ending after `today`, starting before `until`) per unit,
 * merged where a stay exists twice (PMS reservation + the same booking
 * imported from a channel), without any guest data.
 */
export function upcomingStays(items: readonly Occupancy[], today: string, until: string): Map<string, AnonymousStay[]> {
  const out = new Map<string, AnonymousStay[]>();
  const sorted = [...items].filter((o) => o.end > today && o.start < until).sort((a, b) => a.start.localeCompare(b.start));
  for (const o of sorted) {
    const list = out.get(o.roomId) ?? [];
    if (list.some((s) => s.start === o.start && s.end === o.end)) continue;
    const nights = Math.round((Date.parse(`${o.end}T00:00:00Z`) - Date.parse(`${o.start}T00:00:00Z`)) / 86_400_000);
    list.push({ start: o.start, end: o.end, nights, channel: o.source === "channel" });
    out.set(o.roomId, list);
  }
  return out;
}
