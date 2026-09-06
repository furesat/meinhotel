"use client";

import { useMemo, useState, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/submit-button";
import { formatMoneyCents } from "@/lib/invoices/money";
import { formatCentsForMoneyInput, parseMoneyDisplayToCents } from "@/lib/money/display";
import type { PaymentStrings } from "@/lib/payments/i18n";

type QuickMethod = "cash" | "card";

export function QuickCollectForm({
  action,
  reservationId,
  currency,
  openBalanceCents,
  methods,
  returnTo,
  strings,
  idempotencyKey,
  preserveRequestKey = false,
  accountVersion,
  accountChangedLabel,
}: {
  action: (formData: FormData) => Promise<void>;
  reservationId: string;
  currency: string;
  openBalanceCents: number;
  methods: QuickMethod[];
  returnTo: string;
  strings: PaymentStrings;
  idempotencyKey: string;
  preserveRequestKey?: boolean;
  accountVersion?: string;
  accountChangedLabel?: string;
}) {
  // A refresh or concurrent account change must never rotate a payment key.
  // Changed accounts freeze this intent until the operator reopens the account.
  const [stableRequestKey] = useState(idempotencyKey);
  const [initialAccountVersion] = useState(accountVersion);
  const accountChanged = preserveRequestKey && accountVersion !== initialAccountVersion;
  const [amount, setAmount] = useState(openBalanceCents > 0 ? formatCentsForMoneyInput(openBalanceCents) : "");
  const amountCents = useMemo(() => Math.abs(parseMoneyDisplayToCents(amount) ?? 0), [amount]);

  if (methods.length === 0) return null;

  return (
    <form action={action} className="flex flex-wrap items-center gap-2 rounded-xl border bg-emerald-50/50 p-3">
      {accountChanged && <p role="status" className="w-full text-xs">{accountChangedLabel}</p>}
      <PendingFields disabled={accountChanged}>
      <input type="hidden" name="reservation_id" value={reservationId} />
      <input type="hidden" name="type" value="charge" />
      <input type="hidden" name="currency" value={currency} />
      <input type="hidden" name="return_to" value={returnTo} />
      <input type="hidden" name="idempotency_key" value={preserveRequestKey ? stableRequestKey : idempotencyKey} />
      <input type="hidden" name="amount_cents" value={amountCents > 0 ? amountCents : ""} />
      <span className="text-sm font-semibold">{strings.quickPayment}</span>
      <input
        value={amount}
        onChange={(event) => setAmount(event.target.value)}
        onBlur={() => {
          const parsed = parseMoneyDisplayToCents(amount);
          if (parsed !== undefined) setAmount(formatCentsForMoneyInput(Math.abs(parsed)));
        }}
        inputMode="decimal"
        autoComplete="off"
        aria-label={strings.amount}
        placeholder={strings.amountPlaceholder}
        className="h-10 w-28 rounded-xl border bg-white px-3 text-sm tabular-nums"
      />
      {openBalanceCents > 0 && amountCents !== openBalanceCents ? (
        <button
          type="button"
          onClick={() => setAmount(formatCentsForMoneyInput(openBalanceCents))}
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
      </PendingFields>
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

function PendingFields({ children, disabled }: {children: ReactNode; disabled: boolean}) {
  const {pending} = useFormStatus();
  return <fieldset disabled={pending || disabled} className="flex min-w-0 flex-1 flex-wrap items-center gap-2">{children}</fieldset>;
}
