import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatMoneyCents } from "@/lib/invoices/money";
import type { FolioSummary } from "@/lib/payments/folio";
import type { PaymentStrings } from "@/lib/payments/i18n";

export function FolioCard({
  folio,
  strings,
  showActions = true,
  pdfHref,
  variant = "card",
  locked = false,
  showMetrics = true,
  recordHref,
}: {
  folio: FolioSummary;
  strings: PaymentStrings;
  showActions?: boolean;
  pdfHref?: string;
  variant?: "card" | "ledger";
  locked?: boolean;
  /** Hide the totals row when the surrounding screen already shows it. */
  showMetrics?: boolean;
  /** Where the "record payment" button goes; defaults to the local #payment-form anchor. */
  recordHref?: string;
}) {
  const fmt = (cents: number) => formatMoneyCents(cents, folio.currency);
  return (
    <Card className="overflow-hidden">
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
            {!locked ? (
              <Button asChild size="sm" variant="secondary" href={recordHref ?? "#payment-form"}>
                {strings.record}
              </Button>
            ) : null}
          </div>
        ) : null}
      </CardHeader>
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
              </tr>
            </thead>
            <tbody>
              {folio.rows.map((row) => (
                <tr key={row.id} className="border-b">
                  <td className="p-2 tabular-nums">{row.date}</td>
                  <td className="p-2">{strings.rowTypes[row.type]}</td>
                  <td className="p-2">{row.description}</td>
                  <td className="p-2 text-right tabular-nums">
                    {row.debit_cents ? fmt(row.debit_cents) : "—"}
                  </td>
                  <td className="p-2 text-right tabular-nums">
                    {row.credit_cents ? fmt(row.credit_cents) : "—"}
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
                  <td className="p-2">{row.status ?? "—"}</td>
                </tr>
              ))}
              {!folio.rows.length ? (
                <tr>
                  <td
                    colSpan={8}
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
                <div>
                  <p className="font-semibold">{strings.rowTypes[row.type]}</p>
                  <p className="text-xs text-muted-foreground">
                    {row.date} · {row.description}
                  </p>
                </div>
                <p className="font-semibold tabular-nums">
                  {fmt(row.balance_cents)}
                </p>
              </div>
              <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
                <span>
                  {row.debit_cents
                    ? `${strings.debit} ${fmt(row.debit_cents)}`
                    : `${strings.debit} —`}
                </span>
                <span>
                  {row.credit_cents
                    ? `${strings.credit} ${fmt(row.credit_cents)}`
                    : `${strings.credit} —`}
                </span>
              </div>
              <div className="mt-2 flex flex-wrap gap-2 text-xs text-muted-foreground">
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
                <span>{row.status ?? "—"}</span>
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
              <span className={`font-semibold tabular-nums ${folio.openBalanceCents > 0 ? "text-rose-600" : "text-emerald-600"}`}>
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
