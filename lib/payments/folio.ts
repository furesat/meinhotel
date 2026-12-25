import type { AppLanguage } from "@/lib/i18n";
import { hotelDateOf } from "@/lib/dates/format";
import { folioEntryNote, folioEntryText } from "@/lib/payments/folio-text";
import { getPaymentStrings } from "@/lib/payments/i18n";
import { invoiceBalance, netPaidCents, paymentStatus, type PaymentStatus } from "@/lib/payments/balances";
import { accommodationIsInvoiced, isAccommodationTwin } from "@/lib/payments/accommodation-twin";
import type { Invoice, InvoiceItem, Payment } from "@/types/domain";

export type FolioInvoice = Pick<Invoice, "id" | "invoice_number" | "type" | "status" | "total_gross_cents" | "currency" | "issued_at" | "created_at">;
export type FolioInvoiceItem = Pick<InvoiceItem, "id" | "invoice_id" | "description" | "line_gross_cents">;
export type FolioPayment = Pick<Payment, "id" | "type" | "method" | "amount_cents" | "currency" | "paid_at" | "reference" | "notes" | "invoice_id" | "reservation_id" | "fiscal_status">;

export type FolioEntry = { id: string; entry_type: "charge" | "payment" | "refund" | "discount" | "transfer" | "split"; description: string; amount_cents: number; posting_date: string; invoice_id?: string | null; payment_id?: string | null; notes?: string | null; target_window?: string | null; stay_guest_id?: string | null; source?: string | null };
export type FolioRowType = "folio_charge" | "discount" | "transfer" | "split" | "invoice_charge" | "invoice_item" | "payment" | "deposit" | "refund" | "credit_note";
export type FolioRow = {
  id: string;
  date: string;
  type: FolioRowType;
  description: string;
  debit_cents: number;
  credit_cents: number;
  balance_cents: number;
  invoice_id?: string | null;
  payment_id?: string | null;
  status?: string | null;
  currency: string;
};

export type FolioSummary = {
  rows: FolioRow[];
  totalChargesCents: number;
  totalPaymentsCents: number;
  totalRefundsCents: number;
  openBalanceCents: number;
  status: PaymentStatus;
  currency: string;
};

export function buildFolio({ invoices, invoiceItems = [], payments, folioEntries = [], currency, invoicedFolioEntryIds, timezone = "Europe/Vienna", language = "de" }: { invoices: FolioInvoice[]; invoiceItems?: FolioInvoiceItem[]; payments: FolioPayment[]; folioEntries?: FolioEntry[]; currency: string; invoicedFolioEntryIds?: ReadonlySet<string>; timezone?: string; language?: AppLanguage }): FolioSummary {
  const rows: Omit<FolioRow, "balance_cents">[] = [];
  const words = getPaymentStrings(language);
  const numberOr = (invoice: FolioInvoice, fallback: string) => (invoice.invoice_number ? `#${invoice.invoice_number}` : fallback);

  // Once an issued invoice bills the accommodation, its unlinked folio twin is
  // the same money — printing both charges the guest twice for the room.
  // Likewise a folio extra (minibar, restaurant…) that an issued invoice
  // bills line-for-line (invoice_items.folio_entry_id) is inside that invoice.
  const accommodationInvoiced = accommodationIsInvoiced(invoices);
  const countedEntries = folioEntries.filter(
    (entry) => !isAccommodationTwin(entry, accommodationInvoiced) && !invoicedFolioEntryIds?.has(entry.id),
  );

  for (const entry of countedEntries) {
    const credit = entry.amount_cents < 0 || entry.entry_type === "discount" || entry.entry_type === "refund";
    rows.push({
      id: `folio-${entry.id}`,
      date: entry.posting_date,
      type: entry.entry_type === "charge" ? "folio_charge" : entry.entry_type,
      description: [folioEntryText(entry.description, language), entry.target_window && entry.target_window !== "main" ? `${words.folioForm.window} ${entry.target_window}` : null, folioEntryNote(entry.notes)].filter(Boolean).join(" · "),
      debit_cents: credit ? 0 : Math.abs(entry.amount_cents),
      credit_cents: credit ? Math.abs(entry.amount_cents) : 0,
      invoice_id: entry.invoice_id,
      payment_id: entry.payment_id,
      status: "folio",
      currency,
    });
  }
  const itemsByInvoice = new Map<string, FolioInvoiceItem[]>();
  for (const item of invoiceItems) itemsByInvoice.set(item.invoice_id, [...(itemsByInvoice.get(item.invoice_id) ?? []), item]);

  for (const invoice of invoices) {
    const invoiceCurrency = invoice.currency || currency;
    const date = hotelDateOf(invoice.issued_at ?? invoice.created_at, timezone);
    const invoiceItemsForInvoice = itemsByInvoice.get(invoice.id) ?? [];
    if (invoice.type === "credit_note") {
      rows.push({ id: `invoice-${invoice.id}`, date, type: "credit_note", description: numberOr(invoice, words.rowTypes.credit_note), debit_cents: 0, credit_cents: invoiceItemsForInvoice.length ? 0 : Math.abs(invoice.total_gross_cents), invoice_id: invoice.id, status: invoice.status, currency: invoiceCurrency });
      for (const item of invoiceItemsForInvoice) {
        rows.push({ id: `item-${item.id}`, date, type: "invoice_item", description: item.description, debit_cents: Math.max(0, item.line_gross_cents), credit_cents: item.line_gross_cents < 0 ? Math.abs(item.line_gross_cents) : 0, invoice_id: invoice.id, status: invoice.status, currency: invoiceCurrency });
      }
      continue;
    }
    rows.push({ id: `invoice-${invoice.id}`, date, type: "invoice_charge", description: numberOr(invoice, words.rowStatus.draft), debit_cents: invoiceItemsForInvoice.length ? 0 : Math.max(0, invoice.total_gross_cents), credit_cents: 0, invoice_id: invoice.id, status: invoice.status, currency: invoiceCurrency });
    for (const item of invoiceItemsForInvoice) {
      rows.push({ id: `item-${item.id}`, date, type: "invoice_item", description: item.description, debit_cents: Math.max(0, item.line_gross_cents), credit_cents: item.line_gross_cents < 0 ? Math.abs(item.line_gross_cents) : 0, invoice_id: invoice.id, status: invoice.status, currency: invoiceCurrency });
    }
  }

  for (const payment of payments) {
    const isRefund = payment.type === "refund";
    const isDeposit = payment.type === "charge" && !payment.invoice_id;
    rows.push({
      id: `payment-${payment.id}`,
      date: hotelDateOf(payment.paid_at, timezone),
      type: isRefund ? "refund" : isDeposit ? "deposit" : "payment",
      description: [payment.reference, payment.notes].filter(Boolean).join(" · ") || words.methods[payment.method],
      debit_cents: isRefund ? payment.amount_cents : 0,
      credit_cents: isRefund ? 0 : payment.amount_cents,
      invoice_id: payment.invoice_id,
      payment_id: payment.id,
      status: payment.fiscal_status,
      currency: payment.currency || currency,
    });
  }

  const sorted = rows.sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  let balance = 0;
  const withBalance = sorted.map((row) => {
    balance += row.debit_cents - row.credit_cents;
    return { ...row, balance_cents: balance };
  });
  const totalChargesCents = withBalance.reduce((sum, row) => sum + row.debit_cents, 0);
  const totalPaymentsCents = payments.filter((p) => p.type === "charge").reduce((sum, p) => sum + p.amount_cents, 0);
  const totalRefundsCents = payments.filter((p) => p.type === "refund").reduce((sum, p) => sum + p.amount_cents, 0);
  const invoiceTotal = invoices.reduce((sum, invoice) => sum + (invoice.type === "credit_note" ? -Math.abs(invoice.total_gross_cents) : invoice.total_gross_cents), 0);
  const folioTotal = countedEntries.reduce((sum, entry) => sum + entry.amount_cents, 0);
  const openBalanceCents = invoiceBalance(invoiceTotal + folioTotal, payments);
  return { rows: withBalance, totalChargesCents, totalPaymentsCents, totalRefundsCents, openBalanceCents, status: paymentStatus(invoiceTotal + folioTotal, payments), currency };
}


export type ReservationFolioBalance = { paid: number; charges: number; refunds: number; balance: number };
export type ReservationBalancePayment = { reservation_id: string | null; type: string; amount_cents: number };
export type ReservationBalanceEntry = { reservation_id: string | null; entry_type: string; amount_cents: number };

export function buildReservationFolioBalances(payments: ReservationBalancePayment[], entries: ReservationBalanceEntry[]) {
  const balances: Record<string, ReservationFolioBalance> = {};
  const ensure = (id: string) => (balances[id] ??= { paid: 0, charges: 0, refunds: 0, balance: 0 });

  for (const entry of entries) {
    if (!entry.reservation_id) continue;
    const row = ensure(entry.reservation_id);
    const isCredit =
      entry.amount_cents < 0 ||
      entry.entry_type === "payment" ||
      entry.entry_type === "discount" ||
      entry.entry_type === "refund";
    if (isCredit) row.paid += Math.abs(entry.amount_cents);
    else row.charges += Math.abs(entry.amount_cents);
  }

  for (const payment of payments) {
    if (!payment.reservation_id) continue;
    const row = ensure(payment.reservation_id);
    if (payment.type === "charge") row.paid += payment.amount_cents;
    else row.refunds += payment.amount_cents;
  }

  for (const row of Object.values(balances)) row.balance = row.charges - row.paid + row.refunds;
  return balances;
}

export function paidFor(payments: FolioPayment[]) {
  return netPaidCents(payments);
}
