// Business ("program") date — the day the hotel is currently operating in.
//
// A PMS does not follow the wall clock: the business date only advances when a
// night audit closes the day. Until a hotel runs its first audit, the business
// date is simply the hotel's calendar day, so nothing changes for hotels that
// never use the night-audit module.

import { addDays } from "@/lib/calendar/date-range";

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * The business date: the day after the last closed audit, or the hotel's
 * calendar day when no audit has ever been closed.
 */
export function resolveBusinessDate(lastClosedDate: string | null | undefined, calendarToday: string): string {
  if (!lastClosedDate || !ISO_DATE.test(lastClosedDate)) return calendarToday;
  return addDays(lastClosedDate, 1);
}

/** Whole days the business date trails the calendar (0 when up to date). */
export function businessDateLagDays(businessDate: string, calendarToday: string): number {
  const diff = Date.parse(`${calendarToday}T00:00:00Z`) - Date.parse(`${businessDate}T00:00:00Z`);
  return Number.isFinite(diff) && diff > 0 ? Math.round(diff / 86_400_000) : 0;
}

/**
 * A day can be audited only once it has started in the hotel's time zone —
 * closing tomorrow today would post room nights that have not happened yet.
 */
export function canAuditDate(businessDate: string, calendarToday: string): boolean {
  return ISO_DATE.test(businessDate) && businessDate <= calendarToday;
}

/**
 * Arrival guard for check-in and no-show: both only make sense once the
 * arrival day has come. Checking a guest in days early would put the room night,
 * the police report and the occupancy on the wrong day; a no-show before the
 * arrival day is simply wrong.
 */
export function isArrivalDue(checkIn: string, today: string): boolean {
  return ISO_DATE.test(checkIn) && checkIn <= today;
}
