"use client";

import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { PaymentStrings } from "@/lib/payments/i18n";
import type { recordPayment } from "@/server/actions/payments";

type Method = "cash" | "card" | "bank_transfer" | "online";
type PaymentType = "charge" | "refund";
export type ReservationOption = { id: string; label: string };
export type InvoiceOption = { id: string; label: string };

export function PaymentForm({ action, strings, currency, methods, returnTo, reservations = [], invoices = [], defaultReservationId, defaultInvoiceId, defaultType = "charge", compact = false }: { action: typeof recordPayment; strings: PaymentStrings; currency: string; methods: Method[]; returnTo: string; reservations?: ReservationOption[]; invoices?: InvoiceOption[]; defaultReservationId?: string | null; defaultInvoiceId?: string | null; defaultType?: PaymentType; compact?: boolean }) {
  const [amount, setAmount] = useState("");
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
      {!invoiceLocked ? <SearchSelect name="invoice_id" label={strings.invoiceSelector} help={strings.invoiceSelectorHelp} emptyLabel={strings.noInvoice} options={invoices} /> : null}
      <Select name="type" label={strings.type} defaultValue={defaultType} options={[["charge", strings.types.charge], ["refund", strings.types.refund]]} />
      <Select name="method" label={strings.method} options={methods.map((m) => [m, strings.methods[m]] as [string, string])} />
      <div>
        <Label htmlFor={`${returnTo}-amount`}>{strings.amount}</Label>
        <Input id={`${returnTo}-amount`} name="amount_display" inputMode="decimal" autoComplete="off" value={amount} onChange={(event) => setAmount(event.target.value)} placeholder={strings.amountPlaceholder} className="text-base" />
      </div>
      <div><Label htmlFor={`${returnTo}-reference`}>{strings.reference}</Label><Input id={`${returnTo}-reference`} name="reference" /></div>
      <div className="md:col-span-2 xl:col-span-3"><Label htmlFor={`${returnTo}-notes`}>{strings.notes}</Label><Input id={`${returnTo}-notes`} name="notes" /></div>
    </div>
    <Button className="min-h-11 w-full sm:w-fit">{strings.record}</Button>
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

function parseCurrencyToCents(value: string) {
  const normalized = value.replace(/[^\d,.-]/g, "").replace(/\.(?=\d{3}(\D|$))/g, "").replace(",", ".");
  const parsed = Number.parseFloat(normalized);
  return Number.isFinite(parsed) ? Math.round(Math.abs(parsed) * 100) : 0;
}
