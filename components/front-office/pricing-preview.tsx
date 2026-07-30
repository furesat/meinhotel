"use client";

// Live commercial pricing preview for the reservation flows. It calls the
// authoritative preview action whenever the pricing intent changes (dates, room,
// occupancy, child ages, agency, price code, board, contract…), guards against a
// stale response overwriting a newer one, and renders the server-computed
// breakdown: nightly amounts, per-child rule lines, board/tax/commission, total,
// currency, the selected agency/contract/price-code, and any blocking warning.
//
// The preview action is INJECTED so the panel mounts in a DOM harness with a mock
// and imports no server action itself; the real wiring passes
// previewReservationPricing. A failed preview only shows a message — it never
// touches the surrounding form state.

import { useEffect, useRef, useState } from "react";
import { useAppLanguage } from "@/components/i18n/language-context";
import { referenceStrings } from "@/lib/reference-management/i18n";
import { formatMoneyCents } from "@/lib/invoices/money";
import type { PreviewPricingInput, PreviewPricingResult } from "@/server/actions/reservation-pricing-preview";

export type PreviewFn = (input: PreviewPricingInput) => Promise<PreviewPricingResult>;

type State = { status: "idle" | "loading" | "ready"; result?: PreviewPricingResult };

export function PricingPreview({
  intent,
  previewAction,
  /** Previous confirmed total (hotel currency) to show old→new on an edit. */
  previousTotalCents,
  onResult,
}: {
  intent: PreviewPricingInput;
  previewAction: PreviewFn;
  previousTotalCents?: number | null;
  /** Notified on each settled preview so the parent can gate saving. */
  onResult?: (result: PreviewPricingResult) => void;
}) {
  const lang = useAppLanguage();
  const p = referenceStrings(lang).pricing;
  const [state, setState] = useState<State>({ status: "idle" });
  const seq = useRef(0);
  const key = JSON.stringify(intent);

  useEffect(() => {
    const mine = (seq.current += 1);
    setState((cur) => ({ status: "loading", result: cur.result }));
    void Promise.resolve(previewAction(intent))
      .then((result) => {
        if (mine !== seq.current) return; // stale response — a newer request won
        setState({ status: "ready", result });
        onResult?.(result);
      })
      .catch(() => {
        if (mine !== seq.current) return;
        setState({ status: "ready", result: { ok: false, code: "error", message: "" } });
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const result = state.result;
  const money = (cents: number, currency: string) => formatMoneyCents(cents, currency);

  return (
    <section className="rounded-2xl border border-[var(--pms-border)] bg-[var(--pms-card2)] p-3 text-sm" data-testid="pricing-preview">
      <div className="mb-2 flex items-center justify-between">
        <span className="font-semibold">{p.title}</span>
        {state.status === "loading" ? <span className="text-xs text-[var(--pms-text-dim)]" data-testid="pricing-loading">{p.loading}</span> : null}
      </div>

      {result && !result.ok ? (
        <p role="alert" className="rounded-xl border border-[var(--pms-red)] bg-[var(--pms-red-soft)] p-2 text-[var(--pms-red)]" data-testid="pricing-error">
          {result.message}
        </p>
      ) : null}

      {result && result.ok ? (
        result.preview.available ? (
          <div className="grid gap-2" data-testid="pricing-ok">
            <dl className="grid grid-cols-2 gap-x-3 gap-y-1">
              <Row label={p.adults} value={money(result.preview.adultAmountCents, result.preview.currency)} />
              {result.preview.childLines.map((c) => (
                <Row
                  key={c.ordinal}
                  label={`${p.child} ${c.ordinal}${c.pricingKind ? ` · ${c.pricingKind}` : ""}`}
                  value={money(c.chargeCents, result.preview.currency)}
                  testId={`pricing-child-${c.ordinal}`}
                />
              ))}
              {result.preview.boardAmountCents ? <Row label={p.board} value={money(result.preview.boardAmountCents, result.preview.currency)} /> : null}
              {result.preview.discountCents ? <Row label={p.discount} value={`− ${money(result.preview.discountCents, result.preview.currency)}`} /> : null}
              {result.preview.taxCents ? <Row label={p.tax} value={money(result.preview.taxCents, result.preview.currency)} /> : null}
              {result.preview.commissionCents ? <Row label={p.commission} value={money(result.preview.commissionCents, result.preview.currency)} /> : null}
            </dl>
            <div className="flex items-center justify-between border-t border-[var(--pms-border)] pt-2 font-semibold">
              <span>{p.total}</span>
              <span data-testid="pricing-total">{money(result.preview.totalLocalCents, result.preview.hotelCurrency)}</span>
            </div>
            {previousTotalCents != null && previousTotalCents !== result.preview.totalLocalCents ? (
              <p className="rounded-xl border border-[var(--pms-amber)] bg-[var(--pms-amber-soft)] p-2 text-xs" data-testid="pricing-reprice">
                {p.oldTotal}: {money(previousTotalCents, result.preview.hotelCurrency)} → {p.newTotal}: {money(result.preview.totalLocalCents, result.preview.hotelCurrency)}
              </p>
            ) : null}
            <p className="text-xs text-[var(--pms-text-dim)]" data-testid="pricing-trace">
              {[
                result.preview.candidate.agencyId ? `${p.agency}` : null,
                result.preview.candidate.contractId ? `${p.contract}` : null,
                result.preview.candidate.ratePlanId ? `${p.priceCode}` : null,
              ]
                .filter(Boolean)
                .join(" · ") || result.preview.candidate.reason}
            </p>
          </div>
        ) : (
          <div className="grid gap-1" data-testid="pricing-unavailable">
            <p className="text-[var(--pms-text-dim)]">{p.unavailable}</p>
            {result.preview.warnings.slice(0, 4).map((w, i) => (
              <p key={i} className="text-xs text-[var(--pms-text-dim)]">{w.message}</p>
            ))}
          </div>
        )
      ) : null}
    </section>
  );
}

function Row({ label, value, testId }: { label: string; value: string; testId?: string }) {
  return (
    <>
      <dt className="text-[var(--pms-text-dim)]">{label}</dt>
      <dd className="text-right tabular-nums" data-testid={testId}>{value}</dd>
    </>
  );
}
