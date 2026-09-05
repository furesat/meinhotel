"use client";

import { useMemo, useState } from "react";
import { SubmitButton } from "@/components/ui/submit-button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatMoneyCents } from "@/lib/invoices/money";
import { cn } from "@/lib/utils";
import type { PaymentStrings } from "@/lib/payments/i18n";
import type { recordPayment } from "@/server/actions/payments";

type Method = "cash" | "card" | "bank_transfer" | "online";
type PaymentType = "charge" | "refund";
export type ReservationOption = { id: string; label: string };
export type InvoiceOption = { id: string; label: string };

export function PaymentForm({ action, strings, currency, methods, returnTo, idempotencyKey, reservations = [], invoices = [], defaultReservationId, defaultInvoiceId, defaultType = "charge", compact = false, openBalanceCents, defaultAmountCents, showInvoiceSelector = true }: { action: typeof recordPayment; strings: PaymentStrings; currency: string; methods: Method[]; returnTo: string; idempotencyKey: string; reservations?: ReservationOption[]; invoices?: InvoiceOption[]; defaultReservationId?: string | null; defaultInvoiceId?: string | null; defaultType?: PaymentType; compact?: boolean; openBalanceCents?: number | null; defaultAmountCents?: number | null; showInvoiceSelector?: boolean }) {
  // Prefill with the open balance so "take payment" is usually a single click.
  const [amount, setAmount] = useState(defaultAmountCents && defaultAmountCents > 0 ? centsToAmountInput(defaultAmountCents) : "");
  const [method, setMethod] = useState<Method>(methods[0] ?? "card");
  const [paymentType, setPaymentType] = useState<PaymentType>(defaultType);
  const amountCents = useMemo(() => parseCurrencyToCents(amount), [amount]);
  const reservationLocked = Boolean(defaultReservationId);
  const invoiceLocked = Boolean(defaultInvoiceId);
  const grid = compact ? "grid gap-3" : "grid gap-3 md:grid-cols-2 xl:grid-cols-3";

  return <form action={action} className="space-y-3">
    <input type="hidden" name="return_to" value={returnTo} />
    <input type="hidden" name="idempotency_key" value={idempotencyKey} />
    <input type="hidden" name="currency" value={currency} />
    <input type="hidden" name="amount_cents" value={amountCents > 0 ? amountCents : ""} />
    <input type="hidden" name="method" value={method} />
    <input type="hidden" name="type" value={paymentType} />
    {reservationLocked ? <input type="hidden" name="reservation_id" value={defaultReservationId ?? ""} /> : null}
    {invoiceLocked ? <input type="hidden" name="invoice_id" value={defaultInvoiceId ?? ""} /> : null}
    {(reservationLocked || invoiceLocked) ? <p className="rounded-xl bg-muted px-3 py-2 text-xs text-muted-foreground">{strings.prefilledContext}</p> : null}

    <div className="grid gap-3">
      <div>
        <Label>{strings.method}</Label>
        <div className="mt-1 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap" role="group" aria-label={strings.method}>
          {methods.map((item) => (
            <button
              key={item}
              type="button"
              aria-pressed={method === item}
              onClick={() => setMethod(item)}
              className={cn(
                "min-h-12 rounded-xl border px-4 text-sm font-semibold transition sm:min-w-28",
                method === item
                  ? "border-[var(--pms-accent)] bg-[var(--pms-accent-soft)] text-[var(--pms-accent)] shadow-sm"
                  : "border-[var(--pms-border-strong)] bg-[var(--pms-card2)] text-[var(--pms-text)] hover:bg-[var(--pms-card)]",
              )}
            >
              {item === "cash" ? "● " : item === "card" ? "▰ " : item === "bank_transfer" ? "⇄ " : "◎ "}
              {strings.methods[item]}
            </button>
          ))}
        </div>
      </div>

      <div>
        <Label>{strings.type}</Label>
        <div className="mt-1 flex flex-wrap gap-2" role="group" aria-label={strings.type}>
          {(["charge", "refund"] as PaymentType[]).map((item) => (
            <button
              key={item}
              type="button"
              aria-pressed={paymentType === item}
              onClick={() => setPaymentType(item)}
              className={cn(
                "min-h-10 rounded-xl border px-4 text-sm font-semibold transition",
                paymentType === item
                  ? "border-[var(--pms-accent)] bg-[var(--pms-accent-soft)] text-[var(--pms-accent)]"
                  : "border-[var(--pms-border-strong)] bg-[var(--pms-card2)] text-[var(--pms-text)] hover:bg-[var(--pms-card)]",
              )}
            >
              {strings.types[item]}
            </button>
          ))}
        </div>
      </div>
    </div>

    <div className={grid}>
      {!reservationLocked ? <SearchSelect name="reservation_id" label={strings.reservationSelector} help={strings.selectorHelp} emptyLabel={strings.noReservation} options={reservations} /> : null}
      {/* Invoice linking is optional: a payment posts to the reservation folio
          on its own. Screens that already know the context hide this field. */}
      {showInvoiceSelector && !invoiceLocked ? <SearchSelect name="invoice_id" label={strings.invoiceSelector} help={strings.invoiceSelectorHelp} emptyLabel={strings.noInvoice} options={invoices} /> : null}
      <div>
        <Label htmlFor={`${returnTo}-amount`}>{strings.amount}</Label>
        <Input id={`${returnTo}-amount`} name="amount_display" inputMode="decimal" autoComplete="off" value={amount} onChange={(event) => setAmount(event.target.value)} placeholder={strings.amountPlaceholder} className="text-lg font-semibold tabular-nums" />
        {openBalanceCents && openBalanceCents > 0 ? (
          <div className="mt-1 flex flex-wrap gap-2">
            <button type="button" onClick={() => setAmount(centsToAmountInput(openBalanceCents))} className="rounded-full border px-2.5 py-1 text-xs font-medium text-blue-700 hover:bg-blue-50">
              {strings.fillBalance} ({formatDisplayAmount(openBalanceCents, currency)})
            </button>
            <button type="button" onClick={() => setAmount(centsToAmountInput(Math.round(openBalanceCents / 2)))} className="rounded-full border px-2.5 py-1 text-xs font-medium text-muted-foreground hover:bg-muted">
              {strings.fillHalfBalance}
            </button>
          </div>
        ) : null}
      </div>
      <div><Label htmlFor={`${returnTo}-reference`}>{strings.reference}</Label><Input id={`${returnTo}-reference`} name="reference" /></div>
      <div className="md:col-span-2 xl:col-span-3"><Label htmlFor={`${returnTo}-notes`}>{strings.notes}</Label><Input id={`${returnTo}-notes`} name="notes" /></div>
    </div>
    <SubmitButton className="min-h-12 w-full text-base font-semibold sm:w-fit">{strings.record}</SubmitButton>
  </form>;
}

function SearchSelect({ name, label, help, emptyLabel, options }: { name: string; label: string; help: string; emptyLabel: string; options: { id: string; label: string }[] }) {
  return <div>
    <Label htmlFor={name}>{label}</Label>
    <select id={name} name={name} className="min-h-11 w-full rounded-xl border bg-white px-3 text-sm">
      <option value="">{emptyLabel}</option>
      {options.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
    </select>
    <p className="mt-1 text-xs text-muted-foreground">{help}</p>
  </div>;
}

function centsToAmountInput(cents: number) {
  return (cents / 100).toFixed(2);
}

function formatDisplayAmount(cents: number, currency: string) {
  return formatMoneyCents(cents, currency);
}

function parseCurrencyToCents(value: string) {
  const normalized = value.replace(/[^\d,.-]/g, "").replace(/\.(?=\d{3}(\D|$))/g, "").replace(",", ".");
  const parsed = Number.parseFloat(normalized);
  return Number.isFinite(parsed) ? Math.round(Math.abs(parsed) * 100) : 0;
}
