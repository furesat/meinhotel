// Eigentümerabrechnung — the monthly statement a Verwalter sends the owner of
// an Objekt. Stays are attributed to the month they END in (Abreisemonat).
//
//   accommodation revenue (net of VAT, from issued invoices)
// + other revenue entered by hand (e.g. an Airbnb payout; iCal carries no price)
// − management commission (commission % of the net revenue)
// − cleaning (cleaning fee × departures in the month)
// − expenses entered by hand (repairs, supplies …)
// = payout to the owner
//
// The VAT on accommodation is shown for information: the invoicing party (the
// Verwalter / hotel) remits it. City tax is a pass-through and never part of
// the owner's revenue.

export type StatementStay = {
  id: string;
  unit: string;
  guest: string;
  checkIn: string;
  checkOut: string;
  source: "reservation" | "channel";
  /** Accommodation gross / net from issued invoices; null = not invoiced (yet). */
  grossCents: number | null;
  netCents: number | null;
};

export type OwnerEntryKind = "revenue" | "expense" | "payout";
export const OWNER_ENTRY_KINDS: readonly OwnerEntryKind[] = ["revenue", "expense", "payout"];

export type OwnerEntry = { id: string; kind: OwnerEntryKind; description: string; amountCents: number; taxRatePercent: number };

export type OwnerStatement = {
  month: string; // YYYY-MM
  stays: StatementStay[];
  nightsSold: number;
  nightsAvailable: number;
  occupancy: number; // 0..1
  invoicedGrossCents: number;
  invoicedNetCents: number;
  otherRevenueGrossCents: number;
  otherRevenueNetCents: number;
  vatCents: number;
  revenueNetCents: number;
  commissionPercent: number;
  commissionCents: number;
  cleanings: number;
  cleaningFeeCents: number;
  cleaningCents: number;
  expensesCents: number;
  payoutCents: number;
  alreadyPaidCents: number;
  openCents: number;
  uninvoicedStays: number;
};

export function monthRange(month: string): { from: string; to: string; days: number } {
  const [y, m] = month.split("-").map(Number);
  const from = `${month}-01`;
  const next = new Date(Date.UTC(y, m, 1));
  const to = next.toISOString().slice(0, 10);
  return { from, to, days: Math.round((next.getTime() - Date.UTC(y, m - 1, 1)) / 86_400_000) };
}

export function isMonth(value: string | null | undefined): value is string {
  return typeof value === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
}

export function previousMonth(today: string): string {
  const d = new Date(`${today.slice(0, 7)}-01T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() - 1);
  return d.toISOString().slice(0, 7);
}

/** Net of a gross amount at a VAT rate, rounded to the cent. */
export function netOf(grossCents: number, taxRatePercent: number): number {
  return Math.round(grossCents / (1 + Math.max(0, taxRatePercent) / 100));
}

function nightsIn(checkIn: string, checkOut: string, from: string, to: string): number {
  const s = checkIn > from ? checkIn : from;
  const e = checkOut < to ? checkOut : to;
  return s < e ? Math.round((Date.parse(`${e}T00:00:00Z`) - Date.parse(`${s}T00:00:00Z`)) / 86_400_000) : 0;
}

/**
 * Build the statement. `stays` may contain every stay touching the month;
 * revenue counts only those departing in it, occupancy counts the month's
 * nights of all of them (overlapping nights of one unit count once is the
 * caller's job — double bookings are rare and shown on the portfolio).
 */
export function buildOwnerStatement(input: {
  month: string;
  units: number;
  stays: readonly StatementStay[];
  entries: readonly OwnerEntry[];
  commissionPercent: number | null;
  cleaningFeeCents: number | null;
}): OwnerStatement {
  const { from, to, days } = monthRange(input.month);
  const departing = input.stays.filter((s) => s.checkOut >= from && s.checkOut < to).sort((a, b) => a.checkOut.localeCompare(b.checkOut) || a.unit.localeCompare(b.unit));
  const nightsSold = input.stays.reduce((sum, s) => sum + nightsIn(s.checkIn, s.checkOut, from, to), 0);
  const nightsAvailable = Math.max(0, input.units) * days;
  const invoicedGross = departing.reduce((sum, s) => sum + (s.grossCents ?? 0), 0);
  const invoicedNet = departing.reduce((sum, s) => sum + (s.netCents ?? 0), 0);
  const revenueEntries = input.entries.filter((e) => e.kind === "revenue");
  const otherGross = revenueEntries.reduce((sum, e) => sum + e.amountCents, 0);
  const otherNet = revenueEntries.reduce((sum, e) => sum + netOf(e.amountCents, e.taxRatePercent), 0);
  const revenueNet = invoicedNet + otherNet;
  const commissionPercent = Math.min(100, Math.max(0, input.commissionPercent ?? 0));
  const commission = Math.round((revenueNet * commissionPercent) / 100);
  const cleaningFee = Math.max(0, input.cleaningFeeCents ?? 0);
  const cleanings = departing.length;
  const cleaning = cleanings * cleaningFee;
  const expenses = input.entries.filter((e) => e.kind === "expense").reduce((sum, e) => sum + e.amountCents, 0);
  const payout = revenueNet - commission - cleaning - expenses;
  const paid = input.entries.filter((e) => e.kind === "payout").reduce((sum, e) => sum + e.amountCents, 0);
  return {
    month: input.month,
    stays: departing,
    nightsSold,
    nightsAvailable,
    occupancy: nightsAvailable ? Math.min(1, nightsSold / nightsAvailable) : 0,
    invoicedGrossCents: invoicedGross,
    invoicedNetCents: invoicedNet,
    otherRevenueGrossCents: otherGross,
    otherRevenueNetCents: otherNet,
    vatCents: invoicedGross - invoicedNet + (otherGross - otherNet),
    revenueNetCents: revenueNet,
    commissionPercent,
    commissionCents: commission,
    cleanings,
    cleaningFeeCents: cleaningFee,
    cleaningCents: cleaning,
    expensesCents: expenses,
    payoutCents: payout,
    alreadyPaidCents: paid,
    openCents: payout - paid,
    uninvoicedStays: departing.filter((s) => s.source === "reservation" && s.grossCents === null).length,
  };
}

/**
 * Accommodation gross / net per reservation from invoice lines. Only issued
 * invoices count (drafts can change; a cancelled invoice has its credit note).
 */
export function accommodationByReservation(
  lines: readonly { reservation_id: string | null; kind: string; line_gross_cents: number; tax_rate_percent: number }[],
): Map<string, { gross: number; net: number }> {
  const out = new Map<string, { gross: number; net: number }>();
  for (const line of lines) {
    if (!line.reservation_id || line.kind !== "accommodation") continue;
    const current = out.get(line.reservation_id) ?? { gross: 0, net: 0 };
    current.gross += line.line_gross_cents;
    current.net += netOf(line.line_gross_cents, Number(line.tax_rate_percent));
    out.set(line.reservation_id, current);
  }
  return out;
}
