"use client";

// Owner/manager-only dialog for an ARBITRARY manual product (not in the catalog).
// The operator supplies a description, a unit price and a quantity, and MUST pick
// an active folio-postable revenue code — the server derives tax + department
// from that code (never a free-form percentage). For a real catalog product with
// a changed price the terminal uses catalog_override instead, so this dialog is
// only for genuinely off-catalog items. Not rendered for staff/front_office/
// accounting (the RPC rejects them too).

import { useState } from "react";
import type { BarPosRevenueCode } from "@/lib/pos/bar-types";
import type { BarPosStrings } from "@/lib/pos/bar-i18n";
import { PosButton } from "@/components/pos/bar/primitives";

function toCents(value: string): number | null {
  const normalized = value.replace(/[^\d,.-]/g, "").replace(/\.(?=\d{3}(\D|$))/g, "").replace(",", ".");
  const parsed = Number.parseFloat(normalized);
  return Number.isFinite(parsed) ? Math.round(parsed * 100) : null;
}

export function ManualLineModal({
  s,
  revenueCodes,
  onSubmit,
  onClose,
}: {
  s: BarPosStrings;
  revenueCodes: BarPosRevenueCode[];
  onSubmit: (line: { description: string; unitPriceCents: number; quantity: number; revenueCodeId: string; note: string }) => void;
  onClose: () => void;
}) {
  const [description, setDescription] = useState("");
  const [price, setPrice] = useState("");
  const [quantity, setQuantity] = useState(1);
  const [revenueCodeId, setRevenueCodeId] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);

  function submit() {
    const cents = toCents(price);
    const desc = description.trim();
    if (!desc || cents == null || cents <= 0 || !revenueCodeId) {
      setError(s.manual.invalid);
      return;
    }
    onSubmit({ description: desc.slice(0, 300), unitPriceCents: cents, quantity: Math.max(1, quantity), revenueCodeId, note: note.trim().slice(0, 300) });
  }

  const noCodes = revenueCodes.length === 0;

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true" onClick={onClose}>
      <div
        className="w-full max-w-md rounded-2xl border border-[var(--pos-border-strong)] bg-[var(--pos-panel)] p-4 shadow-[var(--pos-shadow)]"
        onClick={(event) => event.stopPropagation()}
      >
        <h2 className="text-base font-semibold text-[var(--pos-text)]">{s.manual.title}</h2>
        <p className="mt-1 text-xs text-[var(--pos-text-dim)]">{s.manual.subtitle}</p>

        {noCodes ? (
          <p className="mt-4 rounded-xl border border-[var(--pos-border)] bg-[var(--pos-card)] p-3 text-sm text-[var(--pos-text-dim)]">
            {s.manual.noRevenueCodes}
          </p>
        ) : (
          <div className="mt-4 space-y-3">
            <label className="block">
              <span className="mb-1 block text-[13px] font-medium text-[var(--pos-text-dim)]">{s.manual.description}</span>
              <input
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                maxLength={300}
                placeholder={s.manual.descriptionPlaceholder}
                className="w-full rounded-xl border p-2.5 text-sm outline-none focus:border-[var(--pos-border-active)]"
              />
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="mb-1 block text-[13px] font-medium text-[var(--pos-text-dim)]">{s.manual.price}</span>
                <input
                  value={price}
                  onChange={(event) => setPrice(event.target.value)}
                  inputMode="decimal"
                  placeholder="0,00"
                  className="w-full rounded-xl border p-2.5 text-sm tabular-nums outline-none focus:border-[var(--pos-border-active)]"
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-[13px] font-medium text-[var(--pos-text-dim)]">{s.manual.quantity}</span>
                <input
                  type="number"
                  min={1}
                  max={100000}
                  value={quantity}
                  onChange={(event) => setQuantity(Math.max(1, Math.round(Number(event.target.value) || 1)))}
                  className="w-full rounded-xl border p-2.5 text-sm tabular-nums outline-none focus:border-[var(--pos-border-active)]"
                />
              </label>
            </div>
            <label className="block">
              <span className="mb-1 block text-[13px] font-medium text-[var(--pos-text-dim)]">{s.manual.revenueCode}</span>
              <select
                value={revenueCodeId}
                onChange={(event) => setRevenueCodeId(event.target.value)}
                className="w-full rounded-xl border bg-[var(--pos-card)] p-2.5 text-sm outline-none focus:border-[var(--pos-border-active)]"
              >
                <option value="">{s.manual.selectRevenueCode}</option>
                {revenueCodes.map((rc) => (
                  <option key={rc.id} value={rc.id}>
                    {[rc.code, rc.name].filter(Boolean).join(" · ")}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block text-[13px] font-medium text-[var(--pos-text-dim)]">{s.order.note}</span>
              <input
                value={note}
                onChange={(event) => setNote(event.target.value)}
                maxLength={300}
                className="w-full rounded-xl border p-2.5 text-sm outline-none focus:border-[var(--pos-border-active)]"
              />
            </label>
            {error ? <p className="text-xs text-[var(--pos-red)]">{error}</p> : null}
          </div>
        )}

        <div className="mt-4 flex justify-end gap-2">
          <PosButton variant="outline" className="min-h-10 px-3 text-sm" onClick={onClose}>
            {s.manual.cancel}
          </PosButton>
          {!noCodes ? (
            <PosButton variant="gold" className="min-h-10 px-3 text-sm" onClick={submit}>
              {s.manual.add}
            </PosButton>
          ) : null}
        </div>
      </div>
    </div>
  );
}
