"use client";

import { useRef, useState } from "react";
import { SubmitButton } from "@/components/ui/submit-button";
import { postFolioCharge, postFolioCorrection } from "@/server/actions/folio";
import { usePendingFolio } from "@/components/front-office/folio-pending";
import { displayToCents } from "@/lib/validations/folio";
import { ProductChargePicker } from "@/components/front-office/product-charge-picker";
import type { getPaymentStrings } from "@/lib/payments/i18n";
import type { SaleProduct } from "@/components/front-office/reservation-detail";

type Mode = "product" | "manual" | "correction";

/**
 * Folio posting panel: one action at a time behind a segmented switch (sell
 * article / manual charge / correction) instead of three forms side by side.
 * Selling an article is the default because it is the everyday case.
 */
export function FolioActionsPanel({
  reservationId,
  today,
  ps,
  products = [],
  currency = "EUR",
}: {
  reservationId: string;
  today: string;
  ps: ReturnType<typeof getPaymentStrings>;
  products?: SaleProduct[];
  currency?: string;
}) {
  const ff = ps.folioForm;
  const [mode, setMode] = useState<Mode>("product");
  const returnTo = `/reservations?selected=${reservationId}&tab=folio`;
  const pendingFolio = usePendingFolio();

  // A stable idempotency token PER operation: created lazily on the client (never
  // rendered into SSR HTML, so no hydration mismatch) and REUSED for every retry
  // while the panel stays mounted. It resets naturally when the panel remounts
  // after a successful post (the redirect) — i.e. once per user operation.
  const chargeToken = useRef<string | null>(null);
  const correctionToken = useRef<string | null>(null);
  const token = (ref: React.MutableRefObject<string | null>) => (ref.current ??= crypto.randomUUID());

  // Optimistic previews mirror the server's parsing (displayToCents); the
  // server-validated posting remains the source of truth and the pending row
  // reverts automatically when the action completes.
  const submitCharge = async (formData: FormData) => {
    const quantity = Number(formData.get("quantity") || 1);
    const unitCents = displayToCents(String(formData.get("unit_price_display") ?? ""));
    pendingFolio?.addPending({
      key: `charge-${Date.now()}`,
      description: String(formData.get("description") ?? ""),
      amountCents: unitCents != null && Number.isFinite(quantity) ? Math.round(unitCents * quantity) : null,
      postingDate: String(formData.get("posting_date") ?? today),
    });
    formData.set("idempotency_key", token(chargeToken));
    await postFolioCharge(formData);
  };
  const submitCorrection = async (formData: FormData) => {
    const entryType = String(formData.get("entry_type") ?? "refund");
    const amountCents = displayToCents(String(formData.get("amount_display") ?? ""));
    const sign = entryType === "transfer" || entryType === "split" ? 1 : -1;
    pendingFolio?.addPending({
      key: `correction-${Date.now()}`,
      description: String(formData.get("description") ?? ""),
      amountCents: amountCents != null ? sign * amountCents : null,
      postingDate: String(formData.get("posting_date") ?? today),
    });
    formData.set("idempotency_key", token(correctionToken));
    await postFolioCorrection(formData);
  };

  const modes: { id: Mode; label: string }[] = [
    { id: "product", label: ff.sellProduct },
    { id: "manual", label: ff.bookCharge },
    { id: "correction", label: ff.correctionTitle },
  ];

  return (
    <div className="grid gap-3 rounded-xl border p-3">
      <div className="flex flex-wrap gap-1 rounded-xl bg-muted p-1" role="tablist" aria-label={ps.quickCharge}>
        {modes.map((m) => (
          <button
            key={m.id}
            type="button"
            role="tab"
            aria-selected={mode === m.id}
            onClick={() => setMode(m.id)}
            className={`rounded-lg px-3 py-1.5 text-sm font-medium transition ${
              mode === m.id ? "bg-white shadow-sm" : "text-muted-foreground hover:text-foreground"
            }`}
          >
            {m.label}
          </button>
        ))}
      </div>

      {mode === "product" ? (
        <ProductChargePicker
          reservationId={reservationId}
          today={today}
          currency={currency}
          products={products}
          strings={{
            sellProduct: ff.sellProduct,
            product: ff.product,
            selectProduct: ff.selectProduct,
            addProduct: ff.addProduct,
            noProducts: ff.noProducts,
            quantity: ff.quantity,
            postingDate: ff.postingDate,
            unitPrice: ff.unitPrice,
            taxRate: ff.taxRate,
            changeProduct: ff.changeProduct,
          }}
        />
      ) : null}

      {mode === "manual" ? (
        <form action={submitCharge} className="grid gap-2">
          <input type="hidden" name="reservation_id" value={reservationId} />
          <input type="hidden" name="return_to" value={returnTo} />
          <input type="hidden" name="target_window" value="main" />
          <input
            name="description"
            required
            placeholder={ff.description}
            aria-label={ff.description}
            className="h-10 rounded-xl border px-3 text-sm"
          />
          <div className="grid grid-cols-3 gap-2">
            <input
              name="quantity"
              type="number"
              step="0.01"
              defaultValue="1"
              aria-label={ff.quantity}
              title={ff.quantity}
              className="h-10 rounded-xl border px-3 text-sm"
            />
            <input
              name="unit_price_display"
              required
              placeholder={ff.unitPricePlaceholder}
              aria-label={ff.unitPrice}
              className="h-10 rounded-xl border px-3 text-sm"
            />
            <input
              name="tax_rate_percent"
              type="number"
              step="0.01"
              defaultValue="10"
              aria-label={ff.taxRate}
              title={ff.taxRate}
              className="h-10 rounded-xl border px-3 text-sm"
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              name="posting_date"
              type="date"
              defaultValue={today}
              aria-label={ff.postingDate}
              className="h-9 rounded-xl border px-3 text-sm"
            />
            <SubmitButton size="sm" className="w-fit">{ff.submit}</SubmitButton>
          </div>
        </form>
      ) : null}

      {mode === "correction" ? (
        <form action={submitCorrection} className="grid gap-2">
          <input type="hidden" name="reservation_id" value={reservationId} />
          <input type="hidden" name="return_to" value={returnTo} />
          <div className="grid gap-2 sm:grid-cols-2">
            <select
              name="entry_type"
              aria-label={ff.correctionType}
              className="h-10 rounded-xl border bg-white px-3 text-sm"
              defaultValue="refund"
            >
              <option value="refund">{ff.refund}</option>
              <option value="discount">{ff.discount}</option>
              <option value="transfer">{ff.transfer}</option>
              <option value="split">{ff.split}</option>
            </select>
            <input
              name="amount_display"
              required
              placeholder={ff.unitPricePlaceholder}
              aria-label={ps.amount}
              className="h-10 rounded-xl border px-3 text-sm"
            />
          </div>
          <input
            name="description"
            required
            placeholder={ff.description}
            aria-label={ff.description}
            className="h-10 rounded-xl border px-3 text-sm"
          />
          <input
            name="reason"
            required
            minLength={3}
            maxLength={500}
            placeholder={ff.reason}
            aria-label={ff.reason}
            className="h-10 rounded-xl border px-3 text-sm"
          />
          <div className="flex flex-wrap items-center gap-2">
            <input
              name="posting_date"
              type="date"
              defaultValue={today}
              aria-label={ff.postingDate}
              className="h-9 rounded-xl border px-3 text-sm"
            />
            <SubmitButton size="sm" variant="secondary" className="w-fit">{ff.correctionTitle}</SubmitButton>
          </div>
        </form>
      ) : null}
    </div>
  );
}
