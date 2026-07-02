"use client";

import { useEffect, useMemo, useState } from "react";
import { useFormStatus } from "react-dom";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/submit-button";
import { formatMoneyCents } from "@/lib/invoices/money";
import { recordPayment } from "@/server/actions/payments";
import type { PaymentStrings } from "@/lib/payments/i18n";

type QuickMethod = "cash" | "card";

/**
 * One-tap payment on the folio tab: the amount is prefilled with the open
 * balance and cash/card each record the payment directly — the receptionist
 * settles a bill without leaving the folio, like on a professional front desk.
 * The full payment form (refunds, bank transfer, references) stays on the
 * Payments tab.
 */
export function QuickCollect({
  reservationId,
  currency,
  openBalanceCents,
  methods,
  returnTo,
  strings,
}: {
  reservationId: string;
  currency: string;
  openBalanceCents: number;
  methods: QuickMethod[];
  returnTo: string;
  strings: PaymentStrings;
}) {
  const [amount, setAmount] = useState(openBalanceCents > 0 ? (openBalanceCents / 100).toFixed(2) : "");
  const [idempotencyKey, setIdempotencyKey] = useState("");
  useEffect(() => {
    setIdempotencyKey(typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `qc-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  }, []);
  const amountCents = useMemo(() => parseCurrencyToCents(amount), [amount]);

  if (methods.length === 0) return null;

  return (
    <form action={recordPayment} className="flex flex-wrap items-center gap-2 rounded-xl border bg-emerald-50/50 p-3">
      <input type="hidden" name="reservation_id" value={reservationId} />
      <input type="hidden" name="type" value="charge" />
      <input type="hidden" name="currency" value={currency} />
      <input type="hidden" name="return_to" value={returnTo} />
      <input type="hidden" name="idempotency_key" value={idempotencyKey} />
      <input type="hidden" name="amount_cents" value={amountCents > 0 ? amountCents : ""} />
      <span className="text-sm font-semibold">{strings.quickPayment}</span>
      <input
        value={amount}
        onChange={(event) => setAmount(event.target.value)}
        inputMode="decimal"
        autoComplete="off"
        aria-label={strings.amount}
        placeholder={strings.amountPlaceholder}
        className="h-10 w-28 rounded-xl border bg-white px-3 text-sm tabular-nums"
      />
      {openBalanceCents > 0 && amountCents !== openBalanceCents ? (
        <button
          type="button"
          onClick={() => setAmount((openBalanceCents / 100).toFixed(2))}
          className="rounded-full border px-2.5 py-1 text-xs font-medium text-blue-700 hover:bg-blue-50"
        >
          {strings.fillBalance} ({formatMoneyCents(openBalanceCents, currency)})
        </button>
      ) : null}
      <div className="ml-auto flex items-center gap-2">
        {methods.map((method) => (
          <MethodButton key={method} method={method} label={strings.methods[method]} disabled={amountCents <= 0} />
        ))}
      </div>
    </form>
  );
}

function MethodButton({ method, label, disabled }: { method: QuickMethod; label: string; disabled: boolean }) {
  const { pending } = useFormStatus();
  return (
    <Button
      type="submit"
      name="method"
      value={method}
      size="sm"
      variant={method === "cash" ? "default" : "secondary"}
      disabled={disabled || pending}
    >
      {pending ? <Spinner /> : null}
      {label}
    </Button>
  );
}

function parseCurrencyToCents(value: string) {
  const normalized = value.replace(/[^\d,.-]/g, "").replace(/\.(?=\d{3}(\D|$))/g, "").replace(",", ".");
  const parsed = Number.parseFloat(normalized);
  return Number.isFinite(parsed) ? Math.round(Math.abs(parsed) * 100) : 0;
}
