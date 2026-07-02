"use client";

import { useEffect, useMemo, useState } from "react";
import { SubmitButton } from "@/components/ui/submit-button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatMoneyCents } from "@/lib/invoices/money";
import type { PaymentStrings } from "@/lib/payments/i18n";
import type { recordPayment } from "@/server/actions/payments";

type Method = "cash" | "card" | "bank_transfer" | "online";
type PaymentType = "charge" | "refund";
export type ReservationOption = { id: string; label: string };
export type InvoiceOption = { id: string; label: string };

export function PaymentForm({ action, strings, currency, methods, returnTo, reservations = [], invoices = [], defaultReservationId, defaultInvoiceId, defaultType = "charge", compact = false, openBalanceCents, defaultAmountCents, showInvoiceSelector = true }: { action: typeof recordPayment; strings: PaymentStrings; currency: string; methods: Method[]; returnTo: string; reservations?: ReservationOption[]; invoices?: InvoiceOption[]; defaultReservationId?: string | null; defaultInvoiceId?: string | null; defaultType?: PaymentType; compact?: boolean; openBalanceCents?: number | null; defaultAmountCents?: number | null; showInvoiceSelector?: boolean }) {
  // Prefill with the open balance so "take payment" is usually a single click.
  const [amount, setAmount] = useState(defaultAmountCents && defaultAmountCents > 0 ? centsToAmountInput(defaultAmountCents) : "");
  // One stable key per rendered form. A double-click or retry re-sends the same
  // key, so the server records the payment exactly once. Generated on the client
  // in an effect (not during render) to avoid an SSR/client hydration mismatch.
  const [idempotencyKey, setIdempotencyKey] = useState("");
  useEffect(() => { setIdempotencyKey(makeIdempotencyKey()); }, []);
  const amountCents = useMemo(() => parseCurrencyToCents(amount), [amount]);
  const reservationLocked = Boolean(defaultReservationId);
  const invoiceLocked = Boolean(defaultInvoiceId);
  const grid = compact ? "grid gap-3" : "grid gap-3 md:grid-cols-2 xl:grid-cols-3";
  return <form action={action} className="space-y-3">
    <input type="hidden" name="return_to" value={returnTo} />
    <input type="hidden" name="idempotency_key" value={idempotencyKey} />
    <input type="hidden" name="currency" value={currency} />
    <input type="hidden" name="amount_cents" value={amountCents > 0 ? amountCents : ""} />
    {reservationLocked ? <input type="hidden" name="reservation_id" value={defaultReservationId ?? ""} /> : null}
    {invoiceLocked ? <input type="hidden" name="invoice_id" value={defaultInvoiceId ?? ""} /> : null}
    {(reservationLocked || invoiceLocked) ? <p className="rounded-xl bg-muted px-3 py-2 text-xs text-muted-foreground">{strings.prefilledContext}</p> : null}
    <div className={grid}>
      {!reservationLocked ? <SearchSelect name="reservation_id" label={strings.reservationSelector} help={strings.selectorHelp} emptyLabel={strings.noReservation} options={reservations} /> : null}
      {/* Invoice linking is optional: a payment posts to the reservation folio
          on its own. Screens that already know the context hide this field. */}
      {showInvoiceSelector && !invoiceLocked ? <SearchSelect name="invoice_id" label={strings.invoiceSelector} help={strings.invoiceSelectorHelp} emptyLabel={strings.noInvoice} options={invoices} /> : null}
      <Select name="type" label={strings.type} defaultValue={defaultType} options={[["charge", strings.types.charge], ["refund", strings.types.refund]]} />
      <Select name="method" label={strings.method} options={methods.map((m) => [m, strings.methods[m]] as [string, string])} />
      <div>
        <Label htmlFor={`${returnTo}-amount`}>{strings.amount}</Label>
        <Input id={`${returnTo}-amount`} name="amount_display" inputMode="decimal" autoComplete="off" value={amount} onChange={(event) => setAmount(event.target.value)} placeholder={strings.amountPlaceholder} className="text-base" />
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
    <SubmitButton className="min-h-11 w-full sm:w-fit">{strings.record}</SubmitButton>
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

function Select({ name, label, options, defaultValue }: { name: string; label: string; options: [string, string][]; defaultValue?: string }) {
  return <div><Label htmlFor={name}>{label}</Label><select id={name} name={name} defaultValue={defaultValue} className="min-h-11 w-full rounded-xl border bg-white px-3 text-sm">{options.map(([value, labelText]) => <option key={value} value={value}>{labelText}</option>)}</select></div>;
}

function makeIdempotencyKey() {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `pay-${Date.now()}-${Math.random().toString(36).slice(2)}`;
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
