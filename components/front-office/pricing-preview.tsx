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

import { translateActionMessage } from "@/lib/messages/action-messages";
import { useEffect, useRef, useState } from "react";
import { useAppLanguage } from "@/components/i18n/language-context";
import { referenceStrings } from "@/lib/reference-management/i18n";
import { formatMoneyCents } from "@/lib/invoices/money";
import type { PreviewPricingInput, PreviewPricingResult } from "@/server/actions/reservation-pricing-preview";

export type PreviewFn = (input: PreviewPricingInput) => Promise<PreviewPricingResult>;

type CommitState = { ok: boolean; error?: string; totalCents?: number; version?: number };
export type CommitFn = (state: CommitState, formData: FormData) => Promise<CommitState> | CommitState;

/** Explicit-confirmation commit. The form carries INTENT ONLY — the server
 *  reloads every pricing fact and recomputes the money itself. */
export type PricingCommitContext = {
  action: CommitFn;
  reservationId: string;
  /** The snapshot version the operator is confirming against. */
  expectedVersion: number;
  contractId?: string | null;
  /** True while pricing-relevant reservation edits are UNSAVED. The commit is
   *  disabled until they are saved and reloaded, so a price can never be stored
   *  for a stay shape the database does not have. */
  dirty?: boolean;
};

type State = { status: "idle" | "loading" | "ready"; result?: PreviewPricingResult };

export function PricingPreview({
  intent,
  previewAction,
  /** Previous confirmed total (hotel currency) to show old→new on an edit. */
  previousTotalCents,
  onResult,
  commit,
}: {
  intent: PreviewPricingInput;
  previewAction: PreviewFn;
  previousTotalCents?: number | null;
  /** Notified on each settled preview so the parent can gate saving. */
  onResult?: (result: PreviewPricingResult) => void;
  /** When present, an explicit "confirm the new price" commit is offered. */
  commit?: PricingCommitContext;
}) {
  const lang = useAppLanguage();
  const p = referenceStrings(lang).pricing;
  const [state, setState] = useState<State>({ status: "idle" });
  const [commitState, setCommitState] = useState<CommitState>({ ok: false });
  const [committing, setCommitting] = useState(false);
  const [zeroReason, setZeroReason] = useState("");
  const seq = useRef(0);
  const key = JSON.stringify(intent);

  // Intent only + the DISPLAYED total as an assertion: the server recomputes the
  // money and rejects any divergence with pricing_changed, so the operator can
  // never store a number other than the one they confirmed.
  async function onCommit(displayedTotalCents: number) {
    if (!commit || committing || commit.dirty) return;
    const formData = new FormData();
    formData.set("reservation_id", commit.reservationId);
    formData.set("expected_version", String(commit.expectedVersion));
    formData.set("contract_id", commit.contractId ?? "");
    formData.set("pricing_status", "confirmed");
    formData.set("previewed_total_cents", String(displayedTotalCents));
    if (zeroReason.trim()) formData.set("zero_price_reason", zeroReason.trim());
    setCommitting(true);
    try {
      setCommitState(await commit.action(commitState, formData));
    } catch {
      setCommitState({ ok: false, error: p.unavailable });
    } finally {
      setCommitting(false);
    }
  }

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
            {/* NOT a <form>: this panel renders inside the reservation edit form
                and nested forms are invalid HTML — the intent is assembled
                programmatically instead. */}
            {commit ? (
              <div className="grid gap-2 border-t border-[var(--pms-border)] pt-2" data-testid="pricing-commit">
                {result.preview.totalLocalCents === 0 ? (
                  <input
                    value={zeroReason}
                    onChange={(event) => setZeroReason(event.target.value)}
                    required
                    placeholder={p.zeroPriceReason}
                    aria-label={p.zeroPriceReason}
                    className="h-9 w-full rounded-xl border border-[var(--pms-border)] bg-[var(--pms-card)] px-3 text-sm"
                    data-testid="pricing-zero-reason"
                  />
                ) : null}
                {commit.dirty ? (
                  <p className="text-xs text-[var(--pms-amber)]" data-testid="pricing-commit-dirty">{p.saveChangesFirst}</p>
                ) : null}
                {commitState.error && !commitState.ok ? (
                  <p role="alert" className="text-xs text-[var(--pms-red)]" data-testid="pricing-commit-error">{translateActionMessage(commitState.error, lang)}</p>
                ) : null}
                {commitState.ok ? (
                  <p className="text-xs text-[var(--pms-green)]" data-testid="pricing-commit-ok">{p.committed}</p>
                ) : (
                  <button
                    type="button"
                    onClick={() => void onCommit(result.preview.totalLocalCents)}
                    disabled={committing || commit.dirty === true || (result.preview.totalLocalCents === 0 && !zeroReason.trim())}
                    className="justify-self-end rounded-lg bg-[var(--pms-accent-fill)] px-4 py-1.5 text-sm font-semibold text-white disabled:opacity-50"
                    data-testid="pricing-commit-confirm"
                  >
                    {committing ? p.loading : p.confirmReprice}
                  </button>
                )}
              </div>
            ) : null}
            <p className="text-xs text-[var(--pms-text-dim)]" data-testid="pricing-trace">
              {[
                result.preview.candidate.agencyId ? p.agency : null,
                result.preview.candidate.contractId ? `${p.contract} ${result.preview.candidate.code ?? ""}`.trim() : null,
                result.preview.candidate.ratePlanId ? `${p.priceCode} ${result.preview.candidate.code ?? ""}`.trim() : null,
              ]
                .filter(Boolean)
                .join(" · ")}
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
