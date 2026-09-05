"use client";

import { useId, useMemo, useState } from "react";
import { SubmitButton } from "@/components/ui/submit-button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatMoneyCents, parseMoneyToCents } from "@/lib/invoices/money";
import type { PaymentStrings } from "@/lib/payments/i18n";
import type { recordPayment } from "@/server/actions/payments";

type Method = "cash" | "card" | "bank_transfer" | "online";
type PaymentType = "charge" | "refund";
export type ReservationOption = { id: string; label: string };
export type InvoiceOption = { id: string; label: string };

export function PaymentForm({ action, strings, currency, methods, returnTo, idempotencyKey, reservations = [], invoices = [], defaultReservationId, defaultInvoiceId, defaultType = "charge", compact = false, openBalanceCents, defaultAmountCents, showInvoiceSelector = true }: { action: typeof recordPayment; strings: PaymentStrings; currency: string; methods: Method[]; returnTo: string; idempotencyKey: string; reservations?: ReservationOption[]; invoices?: InvoiceOption[]; defaultReservationId?: string | null; defaultInvoiceId?: string | null; defaultType?: PaymentType; compact?: boolean; openBalanceCents?: number | null; defaultAmountCents?: number | null; showInvoiceSelector?: boolean }) {
  // Prefill with the open balance so "take payment" is usually a single click.
  const [amount, setAmount] = useState(defaultAmountCents && defaultAmountCents > 0 ? centsToAmountInput(defaultAmountCents) : "");
  const amountCents = useMemo(() => parseMoneyToCents(amount), [amount]);
  const reservationLocked = Boolean(defaultReservationId);
  const invoiceLocked = Boolean(defaultInvoiceId);
  const grid = compact ? "grid gap-3" : "grid gap-3 md:grid-cols-2 xl:grid-cols-3";
  // Ids must be unique per instance: two payment forms on one page (folio +
  // invoice) would otherwise share `id="method"` and every label would focus
  // the first form's control.
  const uid = useId();
  const fieldId = (name: string) => `${uid}-${name}`;
  return <form action={action} className="space-y-3">
    <input type="hidden" name="return_to" value={returnTo} />
    <input type="hidden" name="idempotency_key" value={idempotencyKey} />
    <input type="hidden" name="currency" value={currency} />
    <input type="hidden" name="amount_cents" value={amountCents > 0 ? amountCents : ""} />
    {reservationLocked ? <input type="hidden" name="reservation_id" value={defaultReservationId ?? ""} /> : null}
    {invoiceLocked ? <input type="hidden" name="invoice_id" value={defaultInvoiceId ?? ""} /> : null}
    {(reservationLocked || invoiceLocked) ? <p className="rounded-xl bg-muted px-3 py-2 text-xs text-muted-foreground">{strings.prefilledContext}</p> : null}
    <div className={grid}>
      {!reservationLocked ? <SearchSelect id={fieldId("reservation_id")} name="reservation_id" label={strings.reservationSelector} help={strings.selectorHelp} emptyLabel={strings.noReservation} options={reservations} /> : null}
      {/* Invoice linking is optional: a payment posts to the reservation folio
          on its own. Screens that already know the context hide this field. */}
      {showInvoiceSelector && !invoiceLocked ? <SearchSelect id={fieldId("invoice_id")} name="invoice_id" label={strings.invoiceSelector} help={strings.invoiceSelectorHelp} emptyLabel={strings.noInvoice} options={invoices} /> : null}
      <Select id={fieldId("type")} name="type" label={strings.type} defaultValue={defaultType} options={[["charge", strings.types.charge], ["refund", strings.types.refund]]} />
      <Select id={fieldId("method")} name="method" label={strings.method} options={methods.map((m) => [m, strings.methods[m]] as [string, string])} />
      <div>
        <Label htmlFor={fieldId("amount")}>{strings.amount}</Label>
        <Input id={fieldId("amount")} name="amount_display" inputMode="decimal" autoComplete="off" value={amount} onChange={(event) => setAmount(event.target.value)} placeholder={strings.amountPlaceholder} className="text-base" />
        {/* What will actually be booked, in the hotel's format. The operator
            never has to guess how "1.500" was read. */}
        <p aria-live="polite" className={`mt-1 text-sm font-semibold tabular-nums ${amountCents > 0 ? "text-foreground" : "text-muted-foreground"}`}>
          {amountCents > 0 ? formatMoneyCents(amountCents, currency) : "—"}
        </p>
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
      <div><Label htmlFor={fieldId("reference")}>{strings.reference}</Label><Input id={fieldId("reference")} name="reference" /></div>
      <div className="md:col-span-2 xl:col-span-3"><Label htmlFor={fieldId("notes")}>{strings.notes}</Label><Input id={fieldId("notes")} name="notes" /></div>
    </div>
    <SubmitButton className="min-h-11 w-full sm:w-fit">{strings.record}</SubmitButton>
  </form>;
}

function SearchSelect({ id, name, label, help, emptyLabel, options }: { id: string; name: string; label: string; help: string; emptyLabel: string; options: { id: string; label: string }[] }) {
  return <div>
    <Label htmlFor={id}>{label}</Label>
    <select id={id} name={name} className="min-h-11 w-full rounded-xl border bg-white px-3 text-sm">
      <option value="">{emptyLabel}</option>
      {options.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
    </select>
    <p className="mt-1 text-xs text-muted-foreground">{help}</p>
  </div>;
}

function Select({ id, name, label, options, defaultValue }: { id: string; name: string; label: string; options: [string, string][]; defaultValue?: string }) {
  return <div><Label htmlFor={id}>{label}</Label><select id={id} name={name} defaultValue={defaultValue} className="min-h-11 w-full rounded-xl border bg-white px-3 text-sm">{options.map(([value, labelText]) => <option key={value} value={value}>{labelText}</option>)}</select></div>;
}

function centsToAmountInput(cents: number) {
  return (cents / 100).toFixed(2);
}

function formatDisplayAmount(cents: number, currency: string) {
  return formatMoneyCents(cents, currency);
}
