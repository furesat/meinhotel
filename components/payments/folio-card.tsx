import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { HotelDate } from "@/components/i18n/hotel-date";
import { formatMoneyCents } from "@/lib/invoices/money";
import { FolioRowActions } from "@/components/payments/folio-row-actions";
import type { FolioRow, FolioSummary } from "@/lib/payments/folio";
import type { PaymentStrings } from "@/lib/payments/i18n";

export function FolioCard({
  folio,
  strings,
  showActions = true,
  pdfHref,
  variant = "card",
  locked = false,
  showMetrics = true,
  showHeader = true,
  showRecord = true,
  recordHref,
  reservationId,
  today,
  returnTo,
}: {
  folio: FolioSummary;
  strings: PaymentStrings;
  showActions?: boolean;
  pdfHref?: string;
  variant?: "card" | "ledger";
  locked?: boolean;
  /** Hide the totals row when the surrounding screen already shows it. */
  showMetrics?: boolean;
  /** Hide the card header when the surrounding screen provides its own. */
  showHeader?: boolean;
  /** Hide the "record payment" button when the screen offers its own. */
  showRecord?: boolean;
  /** Where the "record payment" button goes; defaults to the local #payment-form anchor. */
  recordHref?: string;
  /** When set (and not locked), folio charge rows get cancel/refund actions. */
  reservationId?: string;
  today?: string;
  returnTo?: string;
}) {
  const statusLabel = (status: string | null | undefined) => (status ? strings.rowStatus[status] ?? (strings.fiscal as Record<string, string>)[status] ?? status : "—");
  const fmt = (cents: number) => formatMoneyCents(cents, folio.currency);
  const rowActionsEnabled = Boolean(reservationId && today && returnTo && !locked);
  const rowActionStrings = {
    cancelEntry: strings.cancelEntry,
    refundEntry: strings.refundEntry,
    confirmCancelEntry: strings.confirmCancelEntry,
    confirmRefundEntry: strings.confirmRefundEntry,
    stornoPrefix: strings.stornoPrefix,
    refundPrefix: strings.rowTypes.refund,
    reasonLabel: strings.folioForm.reason,
    reasonPlaceholder: strings.correctionReasonPlaceholder,
    amountLabel: strings.amount,
    typeLabel: strings.type,
    confirm: strings.confirmAction,
    cancel: strings.cancelAction,
  };
  const canCorrectRow = (row: FolioRow) =>
    rowActionsEnabled && row.id.startsWith("folio-") && row.type === "folio_charge" && row.debit_cents > 0;
  const rowActions = (row: FolioRow) =>
    canCorrectRow(row) ? (
      <FolioRowActions
        reservationId={reservationId as string}
        entryId={row.id.slice("folio-".length)}
        description={row.description}
        amountCents={row.debit_cents}
        currency={folio.currency}
        today={today as string}
        returnTo={returnTo as string}
        strings={rowActionStrings}
      />
    ) : null;
  const typeTone = (type: FolioRow["type"]) =>
    type === "payment" || type === "deposit"
      ? "bg-emerald-50 text-emerald-700"
      : type === "refund" || type === "credit_note" || type === "discount"
        ? "bg-amber-50 text-amber-700"
        : "bg-slate-100 text-slate-700";
  return (
    <Card className="overflow-hidden">
      {showHeader ? (
      <CardHeader className="gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <CardTitle className="text-base">
            {strings.folio} / {strings.accountCard}
          </CardTitle>
          <p className="text-sm text-muted-foreground">
            {strings.status}: {strings.statuses[folio.status]}{locked ? ` · ${strings.folioLocked}` : ""}
          </p>
        </div>
        {showActions ? (
          <div className="flex flex-wrap gap-2">
            {pdfHref ? (
              <a
                className="inline-flex h-9 items-center justify-center rounded-xl border bg-card px-3 text-sm font-medium transition hover:bg-muted"
                href={pdfHref}
                target="_blank"
                rel="noopener noreferrer"
              >
                {strings.downloadFolio}
              </a>
            ) : null}
            {!locked && showRecord ? (
              <Button asChild size="sm" variant="secondary" href={recordHref ?? "#payment-form"}>
                {strings.record}
              </Button>
            ) : null}
          </div>
        ) : null}
      </CardHeader>
      ) : null}
      <CardContent className="space-y-4">
        {showMetrics ? (
          <div className="grid gap-2 sm:grid-cols-4">
            <Metric
              label={strings.charges}
              value={fmt(folio.totalChargesCents)}
            />
            <Metric
              label={strings.payments}
              value={fmt(folio.totalPaymentsCents)}
            />
            <Metric
              label={strings.refunds}
              value={fmt(folio.totalRefundsCents)}
            />
            <Metric
              label={strings.openBalance}
              value={fmt(folio.openBalanceCents)}
              strong
            />
          </div>
        ) : null}
        <div className="hidden overflow-x-auto md:block">
          <table className="w-full min-w-[760px] text-sm">
            <thead>
              <tr className="border-b text-left text-xs uppercase tracking-wide text-muted-foreground">
                <th className="p-2">{strings.date}</th>
                <th className="p-2">{strings.type}</th>
                <th className="p-2">{strings.notes}</th>
                <th className="p-2 text-right">{strings.debit}</th>
                <th className="p-2 text-right">{strings.credit}</th>
                <th className="p-2 text-right">{strings.balance}</th>
                <th className="p-2">{strings.linkedDocument}</th>
                <th className="p-2">{strings.status}</th>
                {rowActionsEnabled ? <th className="p-2" aria-label={strings.rowActions} /> : null}
              </tr>
            </thead>
            <tbody>
              {folio.rows.map((row) => (
                <tr key={row.id} className="border-b">
                  <td className="p-2 tabular-nums"><HotelDate value={row.date} /></td>
                  <td className="p-2">
                    <span className={`inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${typeTone(row.type)}`}>
                      {strings.rowTypes[row.type]}
                    </span>
                  </td>
                  <td className="p-2">{row.description}</td>
                  <td className="p-2 text-right tabular-nums">
                    {row.debit_cents ? fmt(row.debit_cents) : "—"}
                  </td>
                  <td className="p-2 text-right tabular-nums text-emerald-700">
                    {row.credit_cents ? fmt(row.credit_cents) : <span className="text-muted-foreground">—</span>}
                  </td>
                  <td className="p-2 text-right font-medium tabular-nums">
                    {fmt(row.balance_cents)}
                  </td>
                  <td className="p-2">
                    {row.invoice_id ? (
                      <Link
                        className="underline"
                        href={`/invoices/${row.invoice_id}`}
                      >
                        {strings.invoice}
                      </Link>
                    ) : row.payment_id ? (
                      <Link
                        className="underline"
                        href={`/payments/${row.payment_id}/receipt`}
                      >
                        {strings.receipt}
                      </Link>
                    ) : (
                      "—"
                    )}
                  </td>
                  <td className="p-2">{statusLabel(row.status)}</td>
                  {rowActionsEnabled ? <td className="p-2">{rowActions(row)}</td> : null}
                </tr>
              ))}
              {!folio.rows.length ? (
                <tr>
                  <td
                    colSpan={rowActionsEnabled ? 9 : 8}
                    className="p-6 text-center text-muted-foreground"
                  >
                    {strings.noFolioRows}
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
        <div className="space-y-2 md:hidden">
          {folio.rows.map((row) => (
            <div key={row.id} className="rounded-xl border p-3 text-sm">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ${typeTone(row.type)}`}>
                    {strings.rowTypes[row.type]}
                  </span>
                  <p className="mt-1 text-xs text-muted-foreground">
                    <HotelDate value={row.date} /> · {row.description}
                  </p>
                </div>
                {/* The row's own amount, not the running balance: credits
                    (payments/deposits) green with a minus, charges plain. */}
                <div className="shrink-0 text-right">
                  <p className={`font-semibold tabular-nums ${row.credit_cents ? "text-emerald-700" : ""}`}>
                    {row.credit_cents ? `− ${fmt(row.credit_cents)}` : fmt(row.debit_cents)}
                  </p>
                  <p className="text-[11px] text-muted-foreground tabular-nums">
                    {strings.balance}: {fmt(row.balance_cents)}
                  </p>
                </div>
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                {row.invoice_id ? (
                  <Link
                    className="underline"
                    href={`/invoices/${row.invoice_id}`}
                  >
                    {strings.openInvoice}
                  </Link>
                ) : null}
                {row.payment_id ? (
                  <Link
                    className="underline"
                    href={`/payments/${row.payment_id}/receipt`}
                  >
                    {strings.downloadReceipt}
                  </Link>
                ) : null}
                <span>{statusLabel(row.status)}</span>
                <span className="ml-auto">{rowActions(row)}</span>
              </div>
            </div>
          ))}
          {!folio.rows.length ? (
            <p className="rounded-xl border p-4 text-center text-sm text-muted-foreground">
              {strings.noFolioRows}
            </p>
          ) : null}
        </div>
        {variant === "ledger" && folio.rows.length ? (
          <div className="flex flex-wrap items-center justify-end gap-x-6 gap-y-1 border-t pt-3 text-sm">
            <span className="text-muted-foreground">
              {strings.charges}: <span className="font-medium text-foreground tabular-nums">{fmt(folio.totalChargesCents)}</span>
            </span>
            <span className="text-muted-foreground">
              {strings.openBalance}:{" "}
              <span className={`font-semibold tabular-nums ${folio.openBalanceCents > 0 ? "text-rose-700" : "text-emerald-700"}`}>
                {fmt(folio.openBalanceCents)}
              </span>
            </span>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}

function Metric({
  label,
  value,
  strong,
}: {
  label: string;
  value: string;
  strong?: boolean;
}) {
  return (
    <div className="rounded-xl border bg-card p-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={`${strong ? "text-lg" : ""} font-semibold tabular-nums`}>
        {value}
      </p>
    </div>
  );
}
