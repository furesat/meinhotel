"use client";

import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { SubmitButton } from "@/components/ui/submit-button";
import { formatMoneyCents } from "@/lib/invoices/money";
import { postFolioCorrection } from "@/server/actions/folio";

export type FolioRowActionStrings = {
  cancelEntry: string;
  refundEntry: string;
  confirmCancelEntry: string;
  confirmRefundEntry: string;
  stornoPrefix: string;
  refundPrefix: string;
  reasonLabel: string;
  reasonPlaceholder: string;
  amountLabel: string;
  typeLabel: string;
  confirm: string;
  cancel: string;
};

/**
 * Per-row folio actions (cancel/storno and refund), like professional PMS
 * ledgers. One tap opens a small dialog that shows the original entry and
 * REQUIRES the operator to type a reason before the reversing entry is posted —
 * there is no synthesized/auto-filled reason. The ledger stays append-only.
 */
export function FolioRowActions({
  reservationId,
  entryId,
  description,
  amountCents,
  currency = "EUR",
  today,
  returnTo,
  strings,
}: {
  reservationId: string;
  entryId: string;
  description: string;
  amountCents: number;
  currency?: string;
  today: string;
  returnTo: string;
  strings: FolioRowActionStrings;
}) {
  return (
    <div className="flex items-center gap-1">
      <CorrectionAction
        reservationId={reservationId}
        entryId={entryId}
        entryType="discount"
        sourceDescription={description}
        description={truncate(`${strings.stornoPrefix} · ${description}`)}
        amountCents={amountCents}
        currency={currency}
        today={today}
        returnTo={returnTo}
        label={strings.cancelEntry}
        strings={strings}
      />
      <CorrectionAction
        reservationId={reservationId}
        entryId={entryId}
        entryType="refund"
        sourceDescription={description}
        description={truncate(`${strings.refundPrefix} · ${description}`)}
        amountCents={amountCents}
        currency={currency}
        today={today}
        returnTo={returnTo}
        label={strings.refundEntry}
        strings={strings}
      />
    </div>
  );
}

function CorrectionAction({
  reservationId,
  entryId,
  entryType,
  sourceDescription,
  description,
  amountCents,
  currency,
  today,
  returnTo,
  label,
  strings,
}: {
  reservationId: string;
  entryId: string;
  entryType: "discount" | "refund";
  sourceDescription: string;
  description: string;
  amountCents: number;
  currency: string;
  today: string;
  returnTo: string;
  label: string;
  strings: FolioRowActionStrings;
}) {
  const [open, setOpen] = useState(false);
  // Stable per-operation idempotency token: one reversal of THIS entry is one
  // operation, so a lost-response retry must not double-post the counter-entry.
  // Created once, reused on every retry while mounted, and replaced when the
  // component remounts after a confirmed post (the redirect resets the ref).
  const idemToken = useRef<string | null>(null);

  const submit = async (formData: FormData) => {
    formData.set("idempotency_key", (idemToken.current ??= crypto.randomUUID()));
    await postFolioCorrection(formData);
  };

  return (
    <>
      <Button
        type="button"
        size="sm"
        variant="ghost"
        className="h-7 px-2 text-xs"
        onClick={() => setOpen(true)}
      >
        {label}
      </Button>
      {open ? (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-3 sm:items-center"
          role="dialog"
          aria-modal="true"
          aria-label={label}
          onClick={(e) => {
            if (e.target === e.currentTarget) setOpen(false);
          }}
        >
          <form
            action={submit}
            className="w-full max-w-sm space-y-3 rounded-2xl border bg-card p-4 shadow-xl"
          >
            <input type="hidden" name="reservation_id" value={reservationId} />
            <input type="hidden" name="source_entry_id" value={entryId} />
            <input type="hidden" name="entry_type" value={entryType} />
            <input type="hidden" name="amount_cents" value={amountCents} />
            <input type="hidden" name="description" value={description} />
            <input type="hidden" name="posting_date" value={today} />
            <input type="hidden" name="return_to" value={returnTo} />

            <div>
              <h3 className="text-sm font-semibold">{label}</h3>
              <p className="mt-1 text-xs text-muted-foreground">{sourceDescription}</p>
            </div>
            <dl className="grid grid-cols-2 gap-2 text-xs">
              <div>
                <dt className="text-muted-foreground">{strings.typeLabel}</dt>
                <dd className="font-medium">{label}</dd>
              </div>
              <div className="text-right">
                <dt className="text-muted-foreground">{strings.amountLabel}</dt>
                <dd className="font-semibold tabular-nums">{formatMoneyCents(amountCents, currency)}</dd>
              </div>
            </dl>
            <label className="block text-xs font-medium">
              <span className="mb-1 block">{strings.reasonLabel}</span>
              {/* Operator-entered reason — required, trimmed and length-checked on
                  the server; forwarded EXACTLY as typed (no synthesized default). */}
              <input
                name="reason"
                required
                minLength={3}
                maxLength={500}
                autoFocus
                placeholder={strings.reasonPlaceholder}
                aria-label={strings.reasonLabel}
                className="h-10 w-full rounded-xl border px-3 text-sm"
              />
            </label>
            <div className="flex items-center justify-end gap-2">
              <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>
                {strings.cancel}
              </Button>
              <SubmitButton size="sm">{strings.confirm}</SubmitButton>
            </div>
          </form>
        </div>
      ) : null}
    </>
  );
}

function truncate(value: string) {
  return value.length > 300 ? `${value.slice(0, 297)}…` : value;
}
