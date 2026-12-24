"use client";

// The persistent booking summary: always visible while the guest moves through
// the steps (sticky column on desktop, expandable bar on mobile). It renders the
// SERVER-computed quote only — if no quote has been calculated yet it says so
// instead of estimating a price, so the total can never change at the last step.

import { formatHotelDateRange } from "@/lib/dates/format";
import { useState } from "react";
import type { WebsiteLocale } from "@/lib/website/locale";
import { localizeHotelTerm } from "@/lib/website/marketing-terms";
import type { BookingQuote } from "@/lib/website/quote";
import type { WebsiteDictionary } from "@/lib/website/i18n";
import type { PaymentMode } from "@/lib/website/payment";
import type { Money } from "@/components/website/booking-parts";

export type SummaryStay = { checkIn: string; checkOut: string; adults: number; children: number; rooms: number; nights: number };

export function BookingSummary({
  quote,
  stay,
  dict,
  locale,
  money,
  paymentModes,
  paymentMode,
  onPaymentMode,
  cancellationPolicy,
  action,
}: {
  quote: BookingQuote | null;
  stay: SummaryStay | null;
  dict: WebsiteDictionary;
  locale: WebsiteLocale;
  money: Money;
  paymentModes: PaymentMode[];
  paymentMode: PaymentMode;
  onPaymentMode: (mode: PaymentMode) => void;
  cancellationPolicy: string | null;
  action?: { label: string; onClick: () => void; disabled?: boolean; busy?: boolean };
}) {
  const [open, setOpen] = useState(false);

  const body = (
    <div className="space-y-4">
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[var(--w-accent)]">{dict.booking.summaryTitle}</p>
        {stay ? (
          <p className="mt-2 text-sm text-slate-600">
            {formatHotelDateRange(stay.checkIn, stay.checkOut, locale)} · {stay.nights} {stay.nights === 1 ? dict.common.night : dict.common.nights}
            <br />
            {stay.rooms} {dict.common.rooms} · {stay.adults} {dict.common.adults}
            {stay.children ? ` · ${stay.children} ${dict.common.children}` : ""}
          </p>
        ) : (
          <p className="mt-2 text-sm text-slate-500">{dict.booking.summaryEmpty}</p>
        )}
      </div>

      {quote ? (
        <>
          <dl className="space-y-2 border-t border-slate-200 pt-4 text-sm">
            <div className="flex items-start justify-between gap-3">
              <dt className="text-slate-600">
                {localizeHotelTerm(quote.room.roomLabel, locale)}
                <span className="block text-xs text-slate-500">
                  {localizeHotelTerm(quote.room.rateLabel, locale)}
                  {quote.room.boardLabel ? ` · ${localizeHotelTerm(quote.room.boardLabel, locale)}` : ""}
                  {quote.rooms > 1 ? ` · ×${quote.rooms}` : ""}
                </span>
              </dt>
              <dd className="font-medium">{money(quote.roomsTotalCents)}</dd>
            </div>
            {quote.extras.map((line) => (
              <div key={line.extraId} className="flex items-start justify-between gap-3">
                <dt className="text-slate-600">
                  {line.label}
                  <span className="block text-xs text-slate-500">×{line.quantity}</span>
                </dt>
                <dd className="font-medium">{money(line.totalCents)}</dd>
              </div>
            ))}
            {quote.taxCents > 0 ? (
              <div className="flex items-center justify-between gap-3 text-xs text-slate-500">
                <dt>{dict.common.taxesIncluded}</dt>
                <dd>{money(quote.taxCents)}</dd>
              </div>
            ) : null}
          </dl>

          <div className="flex items-baseline justify-between border-t border-slate-200 pt-4">
            <span className="text-sm font-semibold uppercase tracking-[0.12em] text-slate-600">{dict.booking.summaryTotal}</span>
            <span className="text-2xl font-semibold text-[var(--w-primary)]">{money(quote.totalCents)}</span>
          </div>

          <div className="space-y-2">
            <p className={`text-xs font-semibold uppercase tracking-[0.14em] text-slate-500`}>{dict.booking.payment}</p>
            {paymentModes.length > 1 ? (
              <select
                value={paymentMode}
                onChange={(event) => onPaymentMode(event.target.value as PaymentMode)}
                className="h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm"
              >
                {paymentModes.map((mode) => (
                  <option key={mode} value={mode}>
                    {dict.booking.paymentModes[mode]}
                  </option>
                ))}
              </select>
            ) : (
              <p className="text-sm text-slate-700">{dict.booking.paymentModes[paymentMode]}</p>
            )}
            <div className="flex items-center justify-between text-sm">
              <span className="text-slate-600">{dict.booking.dueNow}</span>
              <span className="font-medium">{money(quote.payment.dueNowCents)}</span>
            </div>
            <div className="flex items-center justify-between text-sm">
              <span className="text-slate-600">{dict.booking.dueAtHotel}</span>
              <span className="font-medium">{money(quote.payment.dueAtHotelCents)}</span>
            </div>
          </div>

          {cancellationPolicy ? (
            <div className="rounded-xl bg-slate-50 p-3 text-xs leading-relaxed text-slate-600">
              <p className="font-semibold text-slate-700">{dict.booking.cancellationPolicy}</p>
              <p className="mt-1">{cancellationPolicy}</p>
            </div>
          ) : null}
        </>
      ) : null}

      {action ? (
        <button
          type="button"
          onClick={action.onClick}
          disabled={action.disabled || action.busy}
          className="inline-flex h-12 w-full items-center justify-center rounded-xl bg-[var(--w-accent)] text-sm font-semibold uppercase tracking-[0.12em] text-[#1b1b1b] transition disabled:cursor-not-allowed disabled:opacity-60"
        >
          {action.busy ? dict.booking.confirming : action.label}
        </button>
      ) : null}
    </div>
  );

  return (
    <>
      <aside className="hidden lg:block">
        <div className="sticky top-28 rounded-2xl border border-slate-200 bg-white p-5 shadow-[0_18px_60px_-40px_rgba(15,23,42,0.5)]">{body}</div>
      </aside>

      <div className="fixed inset-x-0 bottom-0 z-30 w-full min-w-0 max-w-full border-t border-slate-200 bg-white lg:hidden">
        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          className="flex w-full min-w-0 max-w-full items-center justify-between gap-2 overflow-hidden px-4 py-3 text-left"
          aria-expanded={open}
        >
          <span className="min-w-0 text-sm font-semibold text-slate-700">
            {quote ? dict.booking.summaryTotal : dict.booking.summaryTitle}
            {stay ? (
              <span className="block max-w-full truncate text-xs font-normal text-slate-500">
                {formatHotelDateRange(stay.checkIn, stay.checkOut, locale)} · {stay.nights}{" "}
                {stay.nights === 1 ? dict.common.night : dict.common.nights}
              </span>
            ) : null}
          </span>
          <span className="flex max-w-[50%] shrink-0 items-center gap-2">
            {quote ? <span className="min-w-0 truncate text-base font-semibold text-[var(--w-primary)] sm:text-lg">{money(quote.totalCents)}</span> : null}
            <span aria-hidden className="text-slate-400">{open ? "▾" : "▴"}</span>
          </span>
        </button>
        {open ? (
          <div className="max-h-[60vh] overflow-y-auto px-5 pb-5" style={{ paddingBottom: "calc(1.25rem + env(safe-area-inset-bottom))" }}>
            {body}
          </div>
        ) : action ? (
          <div className="px-5 pb-4" style={{ paddingBottom: "calc(1rem + env(safe-area-inset-bottom))" }}>
            <button
              type="button"
              onClick={action.onClick}
              disabled={action.disabled || action.busy}
              className="inline-flex h-12 w-full items-center justify-center rounded-xl bg-[var(--w-accent)] text-sm font-semibold uppercase tracking-[0.12em] text-[#1b1b1b] disabled:opacity-60"
            >
              {action.busy ? dict.booking.confirming : action.label}
            </button>
          </div>
        ) : null}
      </div>
    </>
  );
}
