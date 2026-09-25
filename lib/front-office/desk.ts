import type { FrontOfficeReservation } from './metrics';

export type DeskFilter = 'today' | 'arrivals' | 'departures' | 'in_house' | 'all';
export const deskFilters: DeskFilter[] = ['today', 'arrivals', 'departures', 'in_house', 'all'];
export function normalizeDeskSearch(value: string) {
  return value.toLocaleLowerCase('tr-TR').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ı/g, 'i').trim();
}
export function deskMatches(r: FrontOfficeReservation, filter: DeskFilter, today: string) {
  if (filter === 'all') return true;
  if (filter === 'in_house') return r.status === 'checked_in';
  if (filter === 'arrivals') return r.status === 'confirmed' && r.check_in === today;
  if (filter === 'departures') return r.status === 'checked_in' && r.check_out <= today;
  return r.status === 'checked_in' || (r.status === 'confirmed' && r.check_in <= today);
}
export function searchDesk(rows: FrontOfficeReservation[], query: string, filter: DeskFilter, today: string) {
  const tokens = normalizeDeskSearch(query).split(/\s+/).filter(Boolean);
  return rows.filter(r => {
    // A search deliberately crosses the daily tabs: a room/name must not vanish
    // because the operator last looked at arrivals. Scope is explicit in the UI.
    if (!tokens.length) return deskMatches(r, filter, today);
    const guests = [r.guests, ...(r.reservation_guests ?? []).map(g => g.guests)];
    const haystack = normalizeDeskSearch([r.id, r.rooms?.number, r.check_in, r.check_out,
      ...guests.flatMap(g => [g?.first_name, g?.last_name, g?.email, g?.phone])].filter(Boolean).join(' '));
    return tokens.every(token => haystack.includes(token));
  }).sort((a,b) => {
    const priority = (r: FrontOfficeReservation) => r.status === 'checked_in' ? (r.check_out <= today ? 0 : 1) : r.status === 'confirmed' ? 2 : 3;
    return priority(a) - priority(b) || (a.rooms?.number ?? '').localeCompare(b.rooms?.number ?? '', undefined, {numeric: true}) || a.id.localeCompare(b.id);
  });
}
export type DeskBalance = { charges_cents: number; paid_cents: number; open_cents: number };
export function readDeskBalance(value: unknown): DeskBalance | null {
  if (!value || typeof value !== 'object') return null;
  const b = value as DeskBalance;
  if (![b.charges_cents, b.paid_cents, b.open_cents].every(Number.isSafeInteger)) return null;
  if (b.charges_cents - b.paid_cents !== b.open_cents) return null;
  return b;
}

/** Conservative desk affordance only; the existing transaction remains final authority. */
export function canCompleteDeskCheckout(input: {status: string; balance: DeskBalance | null; billingReview: boolean; fiscalPending: boolean}) {
  return input.status === 'checked_in' && input.balance !== null && input.balance.open_cents === 0 && !input.billingReview && !input.fiscalPending;
}

export type StayAlert = { kind: 'overdue'; days: number } | { kind: 'missed_arrival'; days: number } | { kind: 'departs_today' } | { kind: 'arrives_today' } | null;

/**
 * What the desk must act on for one stay today: an in-house guest past their
 * departure (not checked out), an expected guest past their arrival (never
 * checked in), a departure today, or an arrival today.
 */
export function stayAlert(r: Pick<FrontOfficeReservation, 'status' | 'check_in' | 'check_out'>, today: string): StayAlert {
  if (r.status === 'checked_in') {
    if (r.check_out < today) {
      const days = Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${r.check_out}T00:00:00Z`)) / 86_400_000);
      return { kind: 'overdue', days };
    }
    if (r.check_out === today) return { kind: 'departs_today' };
    return null;
  }
  if (r.status === 'confirmed' && r.check_in === today) return { kind: 'arrives_today' };
  if (r.status === 'confirmed' && r.check_in < today) {
    // Expected guest who never arrived: check in late, mark no-show or cancel.
    const days = Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${r.check_in}T00:00:00Z`)) / 86_400_000);
    return { kind: 'missed_arrival', days };
  }
  return null;
}

// An in-house guest past their departure date (not checked out yet) still
// occupies the room today: the stay runs until tomorrow for occupancy, so the
// room is not offered as free and new bookings are not dropped into it. A
// guest departing today keeps their date, so same-day turnover still works.
export function occupiedUntil(r: Pick<FrontOfficeReservation, 'status' | 'check_out'>, today: string): string {
  if (r.status !== 'checked_in' || r.check_out >= today) return r.check_out;
  const next = new Date(`${today}T00:00:00Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  return next.toISOString().slice(0, 10);
}
