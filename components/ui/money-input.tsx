"use client";

import { useId, useMemo, useState } from "react";
import { Label } from "@/components/ui/label";
import { formatMoneyCents } from "@/lib/invoices/money";
import { formatCentsForMoneyInput, parseMoneyDisplayToCents } from "@/lib/money/display";

/**
 * A money field an operator can actually read: they type major currency units
 * ("120,50"), and the form still posts INTEGER CENTS under the original
 * `*_cents` name via a hidden input.
 *
 * The definition screens still exposed the storage unit directly — a
 * `type="number"` box wanting 12000 for € 120,00. Nobody at a front desk thinks
 * in cents, and a missing pair of zeros silently prices a room at € 1,20.
 *
 * Because the posted field name and value are unchanged, every server schema
 * that already coerces `*_cents` keeps working untouched.
 */
export function MoneyInput({
  name,
  label,
  currency,
  defaultCents,
  required,
  allowNegative = false,
}: {
  name: string;
  label: string;
  currency: string;
  defaultCents?: number | string | null;
  required?: boolean;
  /** Corrections and discounts may be negative; catalog prices may not. */
  allowNegative?: boolean;
}) {
  const uid = useId();
  const [text, setText] = useState(() => {
    if (defaultCents === null || defaultCents === undefined || defaultCents === "") return "";
    const numeric = typeof defaultCents === "number" ? defaultCents : Number(defaultCents);
    return Number.isFinite(numeric) ? formatCentsForMoneyInput(numeric) : "";
  });

  const empty = text.trim() === "";
  const cents = useMemo(() => {
    const parsed = parseMoneyDisplayToCents(text);
    if (parsed === undefined) return null;
    return allowNegative ? parsed : Math.abs(parsed);
  }, [text, allowNegative]);

  return (
    <div>
      <Label htmlFor={uid}>{label}</Label>
      {/* The value the server reads. Left empty when the operator cleared the
          field so optional prices stay optional instead of becoming 0. */}
      <input type="hidden" name={name} value={empty || cents === null ? "" : String(cents)} />
      <div className="relative">
        <input
          id={uid}
          inputMode="decimal"
          autoComplete="off"
          required={required}
          value={text}
          onChange={(event) => setText(event.target.value)}
          placeholder="0,00"
          aria-describedby={`${uid}-resolved`}
          className="h-10 w-full rounded-xl border bg-white px-3 pr-14 text-sm tabular-nums"
        />
        <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">
          {currency}
        </span>
      </div>
      <p
        id={`${uid}-resolved`}
        aria-live="polite"
        className={`mt-1 text-xs tabular-nums ${empty || cents === null ? "text-muted-foreground" : "font-medium text-foreground"}`}
      >
        {empty || cents === null ? "—" : formatMoneyCents(cents, currency)}
      </p>
    </div>
  );
}
