"use client";

// Fiş Önizleme: the light "thermal paper" receipt, plus the modal wrapper used
// by the Yazdır actions across the terminal.

import type { CartTotals, BarPosController } from "@/components/pos/bar/bar-pos-app";
import { PosIcon } from "@/components/pos/bar/icons";

export type ReceiptLine = { description: string; quantity: number; totalCents: number };

export function ReceiptPreview({
  ctrl,
  title,
  lines,
  totals,
  tipCents,
}: {
  ctrl: BarPosController;
  title: string;
  lines: ReceiptLine[];
  totals: CartTotals;
  tipCents?: number;
}) {
  const { s, money } = ctrl;
  const now = new Date();
  const locale = ctrl.data.language === "tr" ? "tr-TR" : ctrl.data.language === "en" ? "en-GB" : "de-DE";
  const stamp = new Intl.DateTimeFormat(locale, {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: ctrl.data.hotel.timezone,
  }).format(now);

  return (
    <div className="pos-receipt relative mx-auto w-full max-w-[300px] rounded-sm px-5 pb-6 pt-5 font-mono text-[12px] leading-relaxed">
      <div className="pos-receipt-edge absolute -bottom-[7px] left-0 h-[14px] w-full rotate-180" aria-hidden />
      <p className="text-center font-sans text-sm font-bold tracking-wide">
        {ctrl.data.hotel.name.toLocaleUpperCase("tr")} BAR
      </p>
      <p className="mt-0.5 text-center text-[11px] text-[#6b6250]">{s.payments.receiptThanks}</p>
      <div className="mt-3 space-y-0.5 border-t border-dashed border-[#b6ac93] pt-2">
        <ReceiptRow label={s.payments.receiptTable} value={title} />
        <ReceiptRow label={s.payments.receiptDate} value={stamp} />
        <ReceiptRow label={s.payments.receiptServer} value={ctrl.data.staff.name} />
      </div>
      <div className="mt-2 space-y-1 border-t border-dashed border-[#b6ac93] pt-2">
        {lines.map((line, index) => (
          <div key={`${line.description}-${index}`} className="flex items-baseline justify-between gap-2">
            <span className="min-w-0 flex-1 truncate">{line.description}</span>
            <span className="shrink-0 tabular-nums text-[#6b6250]">x {line.quantity}</span>
            <span className="w-[4.8rem] shrink-0 text-right tabular-nums">{money(line.totalCents)}</span>
          </div>
        ))}
      </div>
      <div className="mt-2 space-y-0.5 border-t border-dashed border-[#b6ac93] pt-2">
        <ReceiptRow label={s.payments.subtotal} value={money(totals.itemsGrossCents)} />
        {totals.serviceCents > 0 ? <ReceiptRow label={s.payments.serviceCharge} value={money(totals.serviceCents)} /> : null}
        {totals.discountCents > 0 ? <ReceiptRow label={s.payments.discount} value={`-${money(totals.discountCents)}`} /> : null}
        <ReceiptRow
          label={totals.dominantRate != null ? `${s.payments.vat} (%${totals.dominantRate})` : s.payments.vat}
          value={money(totals.vatCents)}
        />
      </div>
      <div className="mt-2 border-t border-dashed border-[#b6ac93] pt-2">
        <div className="flex items-center justify-between font-sans text-[13px] font-bold">
          <span>{s.payments.grandTotal}</span>
          <span className="tabular-nums">{money(totals.totalCents)}</span>
        </div>
        {tipCents && tipCents > 0 ? (
          <>
            <ReceiptRow label={s.payments.tip} value={money(tipCents)} />
            <div className="mt-1 flex items-center justify-between font-sans text-[13px] font-bold">
              <span>{s.payments.newGrandTotal}</span>
              <span className="tabular-nums">{money(totals.totalCents + tipCents)}</span>
            </div>
          </>
        ) : null}
      </div>
      <p className="mt-3 text-center text-[11px] text-[#6b6250]">{s.payments.receiptFooter}</p>
    </div>
  );
}

function ReceiptRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-2">
      <span className="text-[#6b6250]">{label}</span>
      <span className="tabular-nums">{value}</span>
    </div>
  );
}

export function ReceiptModal({
  ctrl,
  payload,
  onClose,
}: {
  ctrl: BarPosController;
  payload: { title: string; lines: ReceiptLine[]; totals: CartTotals; tipCents?: number };
  onClose: () => void;
}) {
  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/70 p-4" role="dialog" aria-modal="true">
      <div className="max-h-full w-full max-w-sm overflow-auto">
        <ReceiptPreview ctrl={ctrl} title={payload.title} lines={payload.lines} totals={payload.totals} tipCents={payload.tipCents} />
        <div className="mt-4 flex justify-center gap-2">
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-2 rounded-xl border border-[var(--pos-border-strong)] bg-[var(--pos-card)] px-5 py-2.5 text-sm font-semibold text-[var(--pos-text)] transition hover:border-[var(--pos-border-active)]"
          >
            <PosIcon name="printer" /> {ctrl.s.payments.printReceipt}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-[var(--pos-accent-border)] bg-[image:var(--pos-primary-button-bg)] px-5 py-2.5 text-sm font-semibold text-[var(--pos-primary-button-text)] shadow-[0_8px_22px_var(--pos-accent-glow)]"
          >
            {ctrl.s.topbar.close}
          </button>
        </div>
      </div>
    </div>
  );
}
