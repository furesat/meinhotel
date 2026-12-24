import { netFromGross } from "@/lib/invoices/money";

export type RevenueInputRow = {
  amount_cents: number;
  tax_rate_percent?: number | null;
  source?: string | null;
  department?: string | null;
  revenue_code?: string | null;
};

export type RevenueLine = {
  key: string;
  department: string;
  revenueCode: string;
  grossCents: number;
  netCents: number;
  taxCents: number;
  count: number;
};

export type RevenueBySource = { source: string; grossCents: number; count: number };

export type RevenueReport = {
  lines: RevenueLine[];
  bySource: RevenueBySource[];
  totalGrossCents: number;
  totalNetCents: number;
  totalTaxCents: number;
  count: number;
};

const UNASSIGNED = "__unassigned__";

/** Entry types that change revenue. Payments and transfers only move money. */
export const REVENUE_ENTRY_TYPES = ["charge", "refund", "discount"] as const;

export type RevenueEntry = RevenueInputRow & { id: string; entry_type: string; source_entry_id?: string | null };

/**
 * Turns folio entries into revenue rows.
 *
 *  - Cancellations and discounts are stored as negative entries without tax or
 *    department; they belong to the charge they correct, so they reduce exactly
 *    that department at that tax rate. Without them the report shows revenue
 *    that was cancelled.
 *  - Nights posted by the day-end carry neither tax rate nor department; they
 *    take the hotel's accommodation rate and department.
 */
export function revenueRows(
  entries: readonly RevenueEntry[],
  originals: ReadonlyMap<string, RevenueEntry>,
  nights: { taxRatePercent: number | null; department: string | null },
): RevenueInputRow[] {
  const own = (entry: RevenueEntry): RevenueInputRow => entry.source === "accommodation"
    ? { ...entry, department: entry.department ?? nights.department, tax_rate_percent: Number(entry.tax_rate_percent ?? 0) || nights.taxRatePercent }
    : entry;
  return entries.map((entry) => {
    const original = entry.entry_type !== "charge" && entry.source_entry_id ? originals.get(entry.source_entry_id) : undefined;
    return { ...own(original ?? entry), amount_cents: entry.amount_cents };
  });
}

/**
 * Aggregate folio charge rows into a department → revenue-code revenue report.
 * Net/tax are derived per row from the gross amount and its tax rate, so the
 * split mirrors the gross-inclusive invoice model. Rows come from
 * `revenueRows`: charges minus their cancellations and discounts.
 */
export function aggregateRevenue(rows: RevenueInputRow[]): RevenueReport {
  const lineMap = new Map<string, RevenueLine>();
  const sourceMap = new Map<string, RevenueBySource>();
  let totalGrossCents = 0;
  let totalNetCents = 0;
  let totalTaxCents = 0;

  for (const row of rows) {
    const gross = Math.round(row.amount_cents);
    const net = netFromGross(gross, Number(row.tax_rate_percent ?? 0));
    const tax = gross - net;
    const department = row.department?.trim() || UNASSIGNED;
    const revenueCode = row.revenue_code?.trim() || "";
    const key = `${department}|${revenueCode}`;

    const line = lineMap.get(key);
    if (line) {
      line.grossCents += gross;
      line.netCents += net;
      line.taxCents += tax;
      line.count += 1;
    } else {
      lineMap.set(key, { key, department, revenueCode, grossCents: gross, netCents: net, taxCents: tax, count: 1 });
    }

    const source = row.source?.trim() || "front_desk";
    const sourceEntry = sourceMap.get(source);
    if (sourceEntry) {
      sourceEntry.grossCents += gross;
      sourceEntry.count += 1;
    } else {
      sourceMap.set(source, { source, grossCents: gross, count: 1 });
    }

    totalGrossCents += gross;
    totalNetCents += net;
    totalTaxCents += tax;
  }

  const lines = [...lineMap.values()].sort(
    (a, b) => b.grossCents - a.grossCents || a.department.localeCompare(b.department),
  );
  const bySource = [...sourceMap.values()].sort((a, b) => b.grossCents - a.grossCents);

  return { lines, bySource, totalGrossCents, totalNetCents, totalTaxCents, count: rows.length };
}

export const REVENUE_UNASSIGNED_KEY = UNASSIGNED;
