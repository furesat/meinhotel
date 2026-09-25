// Folio extras on the reservation invoice.
//
// Everything the desk / POS posts to a reservation folio besides the room
// itself (minibar, restaurant, bar room charges, parking…) has to appear on the
// guest's invoice. Each such folio entry becomes exactly one invoice line that
// remembers the entry (invoice_items.folio_entry_id), so it is billed once:
// an entry on a draft or issued invoice is taken; a cancelled invoice (credit
// note) releases it again.
//
// Corrections (discount / refund entries, negative) are carried as negative
// lines so the invoice equals what the folio shows. Internal window transfers
// and splits net to zero on the reservation and payment rows are not charges.

import { lineGrossCents } from "@/lib/invoices/money";
import { ACCOMMODATION_FOLIO_SOURCE } from "@/lib/payments/accommodation-twin";

export type BillableFolioEntry = {
  id: string;
  entry_type: string;
  description: string;
  quantity?: number | string | null;
  unit_price_gross_cents?: number | null;
  amount_cents: number;
  tax_rate_percent?: number | string | null;
  payment_id?: string | null;
  source?: string | null;
  posting_date?: string | null;
};

export type FolioExtraItem = {
  description: string;
  kind: "extra";
  quantity: number;
  unit_price_gross_cents: number;
  tax_rate_percent: number;
  line_gross_cents: number;
  sort_order: number;
  folio_entry_id: string;
};

const BILLABLE_TYPES = new Set(["charge", "discount", "refund"]);

/** Entries that are a guest charge (or its correction) and not the room itself. */
export function isBillableFolioExtra(entry: BillableFolioEntry): boolean {
  return (
    BILLABLE_TYPES.has(entry.entry_type) &&
    !entry.payment_id &&
    (entry.source ?? "") !== ACCOMMODATION_FOLIO_SOURCE &&
    Number.isInteger(entry.amount_cents) &&
    entry.amount_cents !== 0
  );
}

function num(value: unknown): number {
  const n = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  return Number.isFinite(n) ? n : NaN;
}

/**
 * Invoice lines for the folio extras not yet on a live invoice.
 * `taken` = folio entry ids already on a draft or issued invoice.
 */
export function folioExtraItems(
  entries: readonly BillableFolioEntry[],
  taken: ReadonlySet<string>,
  firstSortOrder: number,
): FolioExtraItem[] {
  const items: FolioExtraItem[] = [];
  const sorted = [...entries]
    .filter((entry) => isBillableFolioExtra(entry) && !taken.has(entry.id))
    .sort((a, b) => (a.posting_date ?? "").localeCompare(b.posting_date ?? ""));
  for (const entry of sorted) {
    const qty = num(entry.quantity);
    const unit = num(entry.unit_price_gross_cents);
    const tax = num(entry.tax_rate_percent);
    // Keep "2 × Bier" when the entry's own quantity × unit is its amount (and
    // the quantity fits the invoice's 3-decimal rule); otherwise one line of
    // the entry amount — the amount is what the folio charged.
    const itemised =
      qty > 0 &&
      Number.isInteger(unit) &&
      Math.round(qty * 1000) === qty * 1000 &&
      lineGrossCents(qty, unit) === entry.amount_cents;
    const quantity = itemised ? qty : 1;
    const unitCents = itemised ? unit : entry.amount_cents;
    items.push({
      description: (entry.description || "").trim().slice(0, 500) || "Extra",
      kind: "extra",
      quantity,
      unit_price_gross_cents: unitCents,
      tax_rate_percent: Number.isFinite(tax) && tax >= 0 && tax <= 100 ? tax : 0,
      line_gross_cents: entry.amount_cents,
      sort_order: firstSortOrder + items.length,
      folio_entry_id: entry.id,
    });
  }
  return items;
}

/** Folio entry ids billed by a live (draft or issued) reservation invoice. */
export function takenFolioEntryIds(
  invoices: readonly { id: string; type?: string | null; status?: string | null }[],
  items: readonly { invoice_id: string; folio_entry_id?: string | null }[],
  statuses: readonly string[] = ["draft", "issued"],
): Set<string> {
  const live = new Set(
    invoices.filter((i) => (i.type ?? "invoice") === "invoice" && statuses.includes(i.status ?? "")).map((i) => i.id),
  );
  const taken = new Set<string>();
  for (const item of items) if (item.folio_entry_id && live.has(item.invoice_id)) taken.add(item.folio_entry_id);
  return taken;
}

/** The RPC rejected `folio_entry_id` because the migration is not applied yet. */
export function isFolioExtraUnsupportedError(error: { message?: string | null } | null | undefined): boolean {
  const message = error?.message ?? "";
  return /unknown_field/.test(message) || /folio_entry_id/.test(message);
}
