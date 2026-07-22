"use client";

import { useRef } from "react";
import { postFolioCorrection } from "@/server/actions/folio";
import { ConfirmSubmit } from "@/components/ui/confirm-submit";

export type FolioRowActionStrings = {
  cancelEntry: string;
  refundEntry: string;
  confirmCancelEntry: string;
  confirmRefundEntry: string;
  stornoPrefix: string;
  refundPrefix: string;
};

/**
 * Per-row folio actions (cancel/storno and refund), like professional PMS
 * ledgers: one tap posts the reversing entry with the description and amount
 * prefilled from the original row — no manual correction form to fill in.
 * The ledger stays append-only; both actions create counter-entries.
 */
export function FolioRowActions({
  reservationId,
  entryId,
  description,
  amountCents,
  today,
  returnTo,
  strings,
}: {
  reservationId: string;
  entryId: string;
  description: string;
  amountCents: number;
  today: string;
  returnTo: string;
  strings: FolioRowActionStrings;
}) {
  return (
    <div className="flex items-center gap-1">
      <CorrectionForm
        reservationId={reservationId}
        entryId={entryId}
        entryType="discount"
        description={truncate(`${strings.stornoPrefix} · ${description}`)}
        amountCents={amountCents}
        today={today}
        returnTo={returnTo}
        label={strings.cancelEntry}
        confirmMessage={strings.confirmCancelEntry}
      />
      <CorrectionForm
        reservationId={reservationId}
        entryId={entryId}
        entryType="refund"
        description={truncate(`${strings.refundPrefix} · ${description}`)}
        amountCents={amountCents}
        today={today}
        returnTo={returnTo}
        label={strings.refundEntry}
        confirmMessage={strings.confirmRefundEntry}
      />
    </div>
  );
}

function CorrectionForm({
  reservationId,
  entryId,
  entryType,
  description,
  amountCents,
  today,
  returnTo,
  label,
  confirmMessage,
}: {
  reservationId: string;
  entryId: string;
  entryType: "discount" | "refund";
  description: string;
  amountCents: number;
  today: string;
  returnTo: string;
  label: string;
  confirmMessage: string;
}) {
  // Stable per-row idempotency token: one reversal of THIS entry is one
  // operation, so a lost-response retry must not double-post the counter-entry.
  const idemToken = useRef<string | null>(null);
  const submit = async (formData: FormData) => {
    formData.set("idempotency_key", (idemToken.current ??= crypto.randomUUID()));
    await postFolioCorrection(formData);
  };
  // A specific, entry-scoped reason (the explicit reversal the operator chose on
  // this exact line) — never the generic synthesized fallback that was removed.
  const reason = `${label}: ${description}`.slice(0, 500);
  return (
    <form action={submit}>
      <input type="hidden" name="reservation_id" value={reservationId} />
      <input type="hidden" name="source_entry_id" value={entryId} />
      <input type="hidden" name="entry_type" value={entryType} />
      <input type="hidden" name="amount_cents" value={amountCents} />
      <input type="hidden" name="description" value={description} />
      <input type="hidden" name="reason" value={reason} />
      <input type="hidden" name="posting_date" value={today} />
      <input type="hidden" name="return_to" value={returnTo} />
      <ConfirmSubmit size="sm" variant="ghost" message={confirmMessage} className="h-7 px-2 text-xs">
        {label}
      </ConfirmSubmit>
    </form>
  );
}

function truncate(value: string) {
  return value.length > 300 ? `${value.slice(0, 297)}…` : value;
}
