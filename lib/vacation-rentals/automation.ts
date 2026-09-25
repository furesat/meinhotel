// Ferienwohnungen automations (pure): which arrivals get their self check-in
// link today, and whether the monthly owner statement is due.

import { addDays } from "@/lib/vacation-rentals/portfolio";

export type AutoCheckinCandidate = {
  reservationId: string;
  checkIn: string;
  status: string;
  guestEmail: string | null;
  autoDays: number | null;
  sentAt: string | null;
};

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Arrivals whose link should go out now: the Objekt has the automation on,
 * the arrival is within `autoDays` days (and not past), the guest has an
 * e-mail, and the link was never sent (manually or automatically).
 */
export function dueCheckinLinks<T extends AutoCheckinCandidate>(items: readonly T[], today: string): T[] {
  return items.filter((c) => {
    if (c.autoDays == null || c.autoDays < 0) return false;
    if (c.status !== "confirmed") return false;
    if (c.sentAt) return false;
    if (!c.guestEmail || !EMAIL.test(c.guestEmail.trim())) return false;
    return c.checkIn >= today && c.checkIn <= addDays(today, c.autoDays);
  });
}

/** The owner statement of the previous month is sent from the 2nd of the month (invoices of the 1st are in). */
export function ownerStatementDue(today: string): { due: boolean; month: string } {
  const d = new Date(`${today.slice(0, 7)}-01T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() - 1);
  return { due: Number(today.slice(8, 10)) >= 2, month: d.toISOString().slice(0, 7) };
}
