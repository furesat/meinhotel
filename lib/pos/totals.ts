import { netFromGross } from "@/lib/invoices/money";

export type PosCheckStatus = "open" | "settled" | "void";
export type PosSettlementMethod = "room" | "cash" | "card";

export type PosCheckItemInput = {
  quantity: number;
  unit_price_gross_cents: number;
  tax_rate_percent?: number | null;
  line_gross_cents?: number | null;
};

export type PosCheckTotals = {
  grossCents: number;
  netCents: number;
  taxCents: number;
  itemCount: number;
};

/** Gross of a single line; trusts a stored line_gross_cents when present. */
export function posLineGross(item: PosCheckItemInput): number {
  if (item.line_gross_cents != null) return Math.round(item.line_gross_cents);
  return Math.round(item.unit_price_gross_cents * item.quantity);
}

/**
 * Totals for a POS check. Net/tax are derived per line from the gross amount
 * and its tax rate (gross-inclusive, mirroring the invoice/folio model) so the
 * sum lines up with what later posts to the folio.
 */
export function posCheckTotals(items: PosCheckItemInput[]): PosCheckTotals {
  let grossCents = 0;
  let netCents = 0;
  for (const item of items) {
    const gross = posLineGross(item);
    grossCents += gross;
    netCents += netFromGross(gross, Number(item.tax_rate_percent ?? 0));
  }
  return { grossCents, netCents, taxCents: grossCents - netCents, itemCount: items.length };
}

/** A check can be edited (items added/removed) only while it is open. */
export function canEditPosCheck(status: PosCheckStatus): boolean {
  return status === "open";
}

/** A check can be settled only when open and it has at least one item. */
export function canSettlePosCheck(status: PosCheckStatus, itemCount: number): boolean {
  return status === "open" && itemCount > 0;
}
