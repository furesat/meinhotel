"use client";

// Ödemeler screen: itemized bill on the left, payment methods + payment detail
// + tip in the middle, split/settings and the live receipt preview on the
// right, and the action row at the bottom. Cash/card/room settle for real via
// the shared settle action; split & tip are on-screen calculations (documented
// as preview-only until backend support exists).

import { useMemo, useState } from "react";
import { cn } from "@/lib/utils";
import { netFromGross } from "@/lib/invoices/money";
import { checkTotalsOf, type BarPosController, type CartTotals } from "@/components/pos/bar/bar-pos-app";
import { PosBadge, PosButton, PosCard, PosRow, PosSectionTitle } from "@/components/pos/bar/primitives";
import { PosIcon } from "@/components/pos/bar/icons";
import { ReceiptPreview } from "@/components/pos/bar/receipt-preview";

type PayMethod = "cash" | "card" | "contactless" | "room" | "multi" | "quick";
type PaymentLine = { id: string; method: Exclude<PayMethod, "multi" | "quick">; amountCents: number };

export function PaymentsScreen({ ctrl }: { ctrl: BarPosController }) {
  const { s, money } = ctrl;
  const [method, setMethod] = useState<PayMethod>("cash");
  const [tipPercent, setTipPercent] = useState<number | "other">(0);
  const [tipCustom, setTipCustom] = useState("");
  const [splitCount, setSplitCount] = useState(2);
  const [splitMode, setSplitMode] = useState<"equal" | "person" | "item" | "custom" | null>(null);
  const [paymentLines, setPaymentLines] = useState<PaymentLine[]>([]);
  const [allocationMethod, setAllocationMethod] = useState<PaymentLine["method"]>("cash");
  const [allocationAmount, setAllocationAmount] = useState("");
  const [editingPayment, setEditingPayment] = useState(false);

  const check = ctrl.checks.find((candidate) => candidate.id === ctrl.payCheckId) ?? null;

  const totals: CartTotals = useMemo(() => {
    if (!check) return { itemsGrossCents: 0, serviceCents: 0, discountCents: 0, vatCents: 0, totalCents: 0, dominantRate: null };
    const base = checkTotalsOf(check);
    const rateGross = new Map<number, number>();
    for (const item of check.items) rateGross.set(item.taxRatePercent, (rateGross.get(item.taxRatePercent) ?? 0) + item.lineGrossCents);
    let dominantRate: number | null = null;
    let max = -1;
    for (const [rate, gross] of rateGross) if (gross > max) [dominantRate, max] = [rate, gross];
    const serviceCents = Math.round((base.grossCents * ctrl.serviceRatePercent) / 100);
    const discountCents = Math.round((base.grossCents * ctrl.discountPercent) / 100);
    let vatCents = base.vatCents;
    const adjust = serviceCents - discountCents;
    if (adjust !== 0 && dominantRate != null) vatCents += adjust - netFromGross(adjust, dominantRate);
    return { itemsGrossCents: base.grossCents, serviceCents, discountCents, vatCents, totalCents: base.grossCents + serviceCents - discountCents, dominantRate };
  }, [check, ctrl.serviceRatePercent, ctrl.discountPercent]);

  const tipCents = useMemo(() => {
    if (tipPercent === "other") {
      const parsed = Number.parseFloat(tipCustom.replace(",", "."));
      return Number.isFinite(parsed) ? Math.max(0, Math.round(parsed * 100)) : 0;
    }
    return Math.round((totals.totalCents * tipPercent) / 100);
  }, [tipPercent, tipCustom, totals.totalCents]);

  const payableCents = totals.totalCents + tipCents;
  const paidCents = method === "multi" ? paymentLines.reduce((sum, line) => sum + line.amountCents, 0) : payableCents;
  const remainingCents = Math.max(0, payableCents - paidCents);

  const guest = ctrl.data.reservations.find((reservation) => reservation.id === (check?.reservationId ?? ctrl.selectedReservationId)) ?? null;

  const receiptLines = (check?.items ?? []).map((item) => ({
    description: item.description,
    quantity: item.quantity,
    totalCents: item.lineGrossCents,
  }));

  function addPaymentLine() {
    const parsed = Number.parseFloat(allocationAmount.replace(",", "."));
    if (!Number.isFinite(parsed) || parsed <= 0) return ctrl.toastErr(s.payments.invalidAmount);
    const amountCents = Math.min(remainingCents, Math.round(parsed * 100));
    if (amountCents <= 0) return ctrl.toastErr(s.payments.nothingRemaining);
    setPaymentLines((current) => [...current, { id: `${Date.now()}-${current.length}`, method: allocationMethod, amountCents }]);
    setAllocationAmount("");
  }

  function fillRemaining() {
    if (remainingCents <= 0) return;
    setAllocationAmount((remainingCents / 100).toFixed(2));
  }

  function resetPaymentEditing() {
    setMethod("multi");
    setPaymentLines([]);
    setAllocationAmount("");
    setEditingPayment(true);
  }

  async function complete() {
    if (!check) return;
    if (method === "room" && !guest) {
      ctrl.toastErr(s.payments.roomNeedsGuest);
      return;
    }
    if (method === "multi") {
      if (paymentLines.length === 0) return ctrl.toastErr(s.payments.addPaymentLineFirst);
      if (remainingCents !== 0) return ctrl.toastErr(s.payments.remainingMustBeZero);
      if (paymentLines.some((line) => line.method === "room") && !guest) return ctrl.toastErr(s.payments.roomNeedsGuest);
    }
    const dbMethod: "cash" | "card" | "room" = method === "room"
      ? "room"
      : method === "multi"
        ? paymentLines.every((line) => line.method === "room") ? "room" : paymentLines.some((line) => line.method === "card" || line.method === "contactless") ? "card" : "cash"
        : method === "cash" || method === "quick" ? "cash" : "card";
    const ok = await ctrl.settleCheck(check.id, dbMethod, {
      reservationId: dbMethod === "room" ? guest?.id ?? null : null,
      serviceCents: totals.serviceCents,
      discountCents: totals.discountCents,
      serviceLabel: `${s.payments.serviceCharge} (%${ctrl.serviceRatePercent})`,
      discountLabel: `${s.payments.discount} (%${ctrl.discountPercent})`,
      dominantRate: totals.dominantRate,
    });
    if (ok) {
      ctrl.setDiscountPercent(0);
      setTipPercent(0);
      setPaymentLines([]);
      setAllocationAmount("");
      setEditingPayment(false);
      setSplitMode(null);
      ctrl.toastOk(s.payments.completed);
    }
  }

  const methodTiles: { key: PayMethod; label: string; icon: string }[] = [
    { key: "cash", label: s.payments.cash, icon: "banknote" },
    { key: "card", label: s.payments.card, icon: "card" },
    { key: "contactless", label: s.payments.contactless, icon: "contactless" },
    { key: "room", label: s.payments.roomAccount, icon: "bell" },
    { key: "multi", label: s.payments.multi, icon: "multi" },
    { key: "quick", label: s.payments.quick, icon: "bolt" },
  ];

  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      <div className="grid min-h-0 flex-1 gap-3 lg:grid-cols-[minmax(260px,320px)_1fr_minmax(230px,270px)_minmax(260px,300px)]">
        {/* Bill / check selector */}
        <PosCard glow className="flex min-h-0 flex-col overflow-auto">
          {!check ? (
            <div className="p-4">
              <PosSectionTitle>{s.payments.openChecks}</PosSectionTitle>
              {ctrl.checks.length === 0 ? (
                <p className="text-sm text-[var(--pos-text-dim)]">{s.payments.noOpenChecks}</p>
              ) : (
                <ul className="space-y-1.5">
                  {ctrl.checks.map((candidate) => {
                    const candidateTotals = checkTotalsOf(candidate);
                    return (
                      <li key={candidate.id}>
                        <button
                          type="button"
                          onClick={() => ctrl.setPayCheckId(candidate.id)}
                          className="flex w-full items-center justify-between gap-2 rounded-xl border border-[var(--pos-border)] px-3 py-3 text-sm transition hover:border-[var(--pos-border-active)]"
                        >
                          <span className="min-w-0">
                            <span className="block truncate font-semibold text-[var(--pos-text)]">{candidate.tableLabel ?? "—"}</span>
                            <span className="block text-[11px] text-[var(--pos-text-dim)]">
                              {candidateTotals.itemCount} {s.payments.items}
                              {candidate.guestName ? ` · ${candidate.guestName}` : ""}
                            </span>
                          </span>
                          <span className="shrink-0 font-semibold tabular-nums text-[var(--pos-accent-text)]">{money(candidateTotals.grossCents)}</span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
              <p className="mt-3 text-xs text-[var(--pos-text-faint)]">{s.payments.pickCheck}</p>
            </div>
          ) : (
            <>
              <div className="flex items-center justify-between gap-2 border-b border-[var(--pos-border)] px-4 py-3.5">
                <div>
                  <h2 className="bar-pos-serif text-xl text-[var(--pos-text)]">{check.tableLabel ?? "—"}</h2>
                  {check.guestName ? <p className="text-[11px] text-[var(--pos-text-dim)]">{check.guestName}</p> : null}
                </div>
                <button
                  type="button"
                  onClick={() => ctrl.setPayCheckId(null)}
                  className="rounded-lg border border-[var(--pos-border)] px-2.5 py-1.5 text-xs text-[var(--pos-text-dim)] transition hover:border-[var(--pos-border-active)] hover:text-[var(--pos-accent-text)]"
                >
                  ⇄ {s.payments.openChecks}
                </button>
              </div>
              <div className="min-h-0 flex-1 overflow-auto px-4 py-2">
                <ul className="divide-y divide-[var(--pos-border)]">
                  {check.items.map((item) => (
                    <li key={item.id} className="flex items-center justify-between gap-2 py-2 text-sm">
                      <span className="min-w-0 flex-1 truncate text-[var(--pos-text)]">{item.description}</span>
                      <span className="shrink-0 tabular-nums text-[var(--pos-text-dim)]">{item.quantity}</span>
                      <span className="w-[4.6rem] shrink-0 text-right tabular-nums text-[var(--pos-text-dim)]">{money(item.unitPriceCents)}</span>
                      <span className="w-[4.8rem] shrink-0 text-right font-semibold tabular-nums">{money(item.lineGrossCents)}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <div className="space-y-1.5 border-t border-[var(--pos-border)] px-4 py-3">
                <PosRow label={s.payments.subtotal} value={money(totals.itemsGrossCents)} />
                <PosRow label={`${s.payments.serviceCharge} (%${ctrl.serviceRatePercent})`} value={money(totals.serviceCents)} />
                {totals.discountCents > 0 ? (
                  <PosRow label={`${s.payments.discount} (%${ctrl.discountPercent})`} value={`−${money(totals.discountCents)}`} tone="red" />
                ) : null}
                <PosRow
                  label={totals.dominantRate != null ? `${s.payments.vat} (%${totals.dominantRate})` : s.payments.vat}
                  value={money(totals.vatCents)}
                />
                <div className="flex items-center justify-between border-t border-[var(--pos-border)] pt-2">
                  <span className="text-sm font-bold tracking-wide">{s.payments.grandTotal}</span>
                  <span className="bar-pos-serif text-2xl font-semibold tabular-nums text-[var(--pos-accent-text)]">{money(totals.totalCents)}</span>
                </div>
              </div>
            </>
          )}
        </PosCard>

        {/* Methods + detail + tip */}
        <div className="flex min-h-0 flex-col gap-3 overflow-auto">
          <PosCard className="p-4">
            <PosSectionTitle>{s.payments.method}</PosSectionTitle>
            <div className="grid grid-cols-3 gap-2">
              {methodTiles.map((tile) => (
                <button
                  key={tile.key}
                  type="button"
                  onClick={() => setMethod(tile.key)}
                  className={cn(
                    "flex min-h-[4.6rem] flex-col items-center justify-center gap-1.5 rounded-xl border text-sm font-medium transition",
                    method === tile.key
                      ? "border-[var(--pos-border-active)] bg-[image:var(--pos-active-bg)] text-[var(--pos-accent-text)] shadow-[var(--pos-active-shadow)]"
                      : "border-[var(--pos-border)] bg-[var(--pos-card)]/60 text-[var(--pos-text-dim)] hover:border-[var(--pos-border-strong)] hover:text-[var(--pos-text)]",
                  )}
                >
                  <PosIcon name={tile.icon} className="h-6 w-6" />
                  {tile.label}
                </button>
              ))}
            </div>
            {method === "room" ? (
              <p className="mt-2 text-xs text-[var(--pos-text-dim)]">
                {guest ? (
                  <span className="inline-flex items-center gap-1.5">
                    <PosIcon name="bed" className="h-4 w-4" /> {s.roomCharge.room} {guest.roomNumber ?? "—"} · {guest.guestName}
                  </span>
                ) : (
                  s.payments.roomNeedsGuest
                )}
              </p>
            ) : null}
          </PosCard>

          <PosCard className="p-4">
            <PosSectionTitle right={editingPayment ? <PosBadge tone="gold">{s.payments.editing}</PosBadge> : null}>{s.payments.detail}</PosSectionTitle>
            <div className="space-y-1.5">
              {method === "multi" ? (
                <>
                  <div className="grid grid-cols-[1fr_8rem_auto] gap-2">
                    <select
                      value={allocationMethod}
                      onChange={(event) => setAllocationMethod(event.target.value as PaymentLine["method"])}
                      className="h-11 rounded-xl border px-3 text-sm outline-none focus:border-[var(--pos-border-active)]"
                      aria-label={s.payments.paymentMethod}
                    >
                      <option value="cash">{s.payments.cash}</option>
                      <option value="card">{s.payments.card}</option>
                      <option value="contactless">{s.payments.contactless}</option>
                      <option value="room">{s.payments.roomAccount}</option>
                    </select>
                    <input
                      value={allocationAmount}
                      onChange={(event) => setAllocationAmount(event.target.value)}
                      inputMode="decimal"
                      placeholder="0,00"
                      aria-label={s.payments.paymentAmount}
                      className="h-11 rounded-xl border px-3 text-sm outline-none focus:border-[var(--pos-border-active)]"
                    />
                    <PosButton className="min-h-11 px-3" disabled={!check || remainingCents <= 0} onClick={addPaymentLine}>
                      <PosIcon name="plus" /> {s.payments.addLine}
                    </PosButton>
                  </div>
                  <button type="button" onClick={fillRemaining} className="text-xs font-semibold text-[var(--pos-accent-text)] hover:underline">
                    {s.payments.fillRemaining}
                  </button>
                  {paymentLines.length === 0 ? (
                    <p className="rounded-xl border border-dashed border-[var(--pos-border)] px-3 py-2 text-xs text-[var(--pos-text-dim)]">{s.payments.noPaymentLines}</p>
                  ) : (
                    <ul className="space-y-1.5">
                      {paymentLines.map((line) => (
                        <li key={line.id} className="flex items-center justify-between gap-2 rounded-xl border border-[var(--pos-border)] bg-[var(--pos-card)]/50 px-3 py-2 text-sm">
                          <span className="font-medium text-[var(--pos-text)]">{line.method === "cash" ? s.payments.cash : line.method === "card" ? s.payments.card : line.method === "contactless" ? s.payments.contactless : s.payments.roomAccount}</span>
                          <span className="ml-auto font-semibold tabular-nums text-[var(--pos-accent-text)]">{money(line.amountCents)}</span>
                          <button type="button" onClick={() => setPaymentLines((current) => current.filter((item) => item.id !== line.id))} className="rounded-lg px-2 py-1 text-xs text-[var(--pos-text-dim)] hover:bg-[var(--pos-card2)] hover:text-[var(--pos-red)]">
                            {s.order.remove}
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                  <PosRow label={s.payments.paidTotal} value={money(paidCents)} tone="green" />
                </>
              ) : (
                <PosRow label={s.payments.paidTotal} value={money(check ? paidCents : 0)} tone="green" />
              )}
              <div className="flex items-center justify-between border-t border-[var(--pos-border)] pt-2">
                <span className="text-sm font-semibold">{s.payments.remaining}</span>
                <span className={cn("text-lg font-bold tabular-nums", remainingCents > 0 ? "text-[var(--pos-amber)]" : "text-[var(--pos-green)]")}>
                  {money(check ? remainingCents : 0)}
                </span>
              </div>
            </div>
          </PosCard>

          <PosCard className="p-4">
            <PosSectionTitle>{s.payments.addTip}</PosSectionTitle>
            <div className="grid grid-cols-5 gap-1.5">
              {([0, 5, 10, 15] as const).map((value) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => setTipPercent(value)}
                  className={cn(
                    "flex min-h-[3.4rem] flex-col items-center justify-center rounded-xl border text-sm font-semibold transition",
                    tipPercent === value
                      ? "border-[var(--pos-border-active)] bg-[image:var(--pos-active-bg)] text-[var(--pos-accent-text)]"
                      : "border-[var(--pos-border)] text-[var(--pos-text-dim)] hover:border-[var(--pos-border-strong)]",
                  )}
                >
                  %{value}
                  <span className="text-[10px] font-normal tabular-nums">{money(Math.round((totals.totalCents * value) / 100))}</span>
                </button>
              ))}
              <button
                type="button"
                onClick={() => setTipPercent("other")}
                className={cn(
                  "flex min-h-[3.4rem] flex-col items-center justify-center rounded-xl border text-sm font-semibold transition",
                  tipPercent === "other"
                    ? "border-[var(--pos-border-active)] bg-[image:var(--pos-active-bg)] text-[var(--pos-accent-text)]"
                    : "border-[var(--pos-border)] text-[var(--pos-text-dim)] hover:border-[var(--pos-border-strong)]",
                )}
              >
                {s.payments.tipOther}
              </button>
            </div>
            {tipPercent === "other" ? (
              <input
                value={tipCustom}
                onChange={(event) => setTipCustom(event.target.value)}
                inputMode="decimal"
                placeholder="0,00"
                aria-label={s.payments.tipAmount}
                className="mt-2 h-11 w-full rounded-xl border px-3 text-sm outline-none focus:border-[var(--pos-border-active)]"
              />
            ) : null}
            <div className="mt-2.5 space-y-1 border-t border-[var(--pos-border)] pt-2">
              <PosRow label={s.payments.tipAmount} value={money(tipCents)} />
              <PosRow label={s.payments.newTotal} value={money(totals.totalCents + tipCents)} strong tone="gold" />
            </div>
          </PosCard>
        </div>

        {/* Split + settings */}
        <div className="flex min-h-0 flex-col gap-3 overflow-auto">
          <PosCard className="p-4">
            <PosSectionTitle>{s.payments.splitTitle}</PosSectionTitle>
            <div className="space-y-1.5">
              <SplitTile
                icon="users"
                label={s.payments.splitEqual}
                hint={
                  splitMode === "equal"
                    ? `${splitCount} ${s.payments.splitEqualHint} · ${money(Math.ceil(totals.totalCents / Math.max(1, splitCount)))} ${s.payments.splitPreviewPerPerson}`
                    : `${splitCount} ${s.payments.splitEqualHint}`
                }
                active={splitMode === "equal"}
                onClick={() => {
                  if (splitMode === "equal") setSplitCount((value) => (value >= 8 ? 2 : value + 1));
                  setSplitMode("equal");
                }}
              />
              <SplitTile icon="user" label={s.payments.splitByPerson} hint={s.payments.splitByPersonHint} active={splitMode === "person"} onClick={() => setSplitMode("person")} />
              <SplitTile icon="glass" label={s.payments.splitByItem} hint={s.payments.splitByItemHint} active={splitMode === "item"} onClick={() => setSplitMode("item")} />
              <SplitTile icon="sliders" label={s.payments.splitCustom} hint={s.payments.splitCustomHint} active={splitMode === "custom"} onClick={() => setSplitMode("custom")} />
            </div>
            {splitMode ? <PosBadge tone="dim" className="mt-2">{s.payments.notPersisted}</PosBadge> : null}
          </PosCard>

          <PosCard className="p-4">
            <PosSectionTitle>{s.payments.settings}</PosSectionTitle>
            <div className="space-y-1.5">
              <button
                type="button"
                onClick={() => {
                  const value = window.prompt(`${s.payments.editService} (%)`, String(ctrl.serviceRatePercent));
                  if (value == null) return;
                  const parsed = Number.parseFloat(value.replace(",", "."));
                  if (Number.isFinite(parsed) && parsed >= 0 && parsed <= 30) ctrl.setServiceRatePercent(Math.round(parsed));
                }}
                className="flex w-full items-center justify-between rounded-xl border border-[var(--pos-border)] px-3 py-3 text-sm text-[var(--pos-text)] transition hover:border-[var(--pos-border-active)]"
              >
                <span className="inline-flex items-center gap-2"><PosIcon name="pencil" className="h-4 w-4" /> {s.payments.editService}</span>
                <span className="tabular-nums text-[var(--pos-accent-text)]">%{ctrl.serviceRatePercent}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const value = window.prompt(`${s.payments.applyDiscount} (%)`, String(ctrl.discountPercent));
                  if (value == null) return;
                  const parsed = Number.parseFloat(value.replace(",", "."));
                  if (Number.isFinite(parsed) && parsed >= 0 && parsed <= 100) ctrl.setDiscountPercent(Math.round(parsed));
                }}
                className="flex w-full items-center justify-between rounded-xl border border-[var(--pos-border)] px-3 py-3 text-sm text-[var(--pos-text)] transition hover:border-[var(--pos-border-active)]"
              >
                <span className="inline-flex items-center gap-2"><PosIcon name="pencil" className="h-4 w-4" /> {s.payments.applyDiscount}</span>
                <span className="tabular-nums text-[var(--pos-accent-text)]">{ctrl.discountPercent > 0 ? `−${money(totals.discountCents)}` : "—"}</span>
              </button>
              <div className="flex w-full items-center justify-between rounded-xl border border-[var(--pos-border)] px-3 py-3 text-sm">
                <span className="text-[var(--pos-text)]">{s.payments.discountApproval}</span>
                <span className="flex items-center gap-1.5 text-[var(--pos-green)]">
                  {s.payments.approvedByGm} <span aria-hidden>✓</span>
                </span>
              </div>
            </div>
          </PosCard>
        </div>

        {/* Receipt preview */}
        <PosCard className="min-h-0 overflow-auto p-4">
          <PosSectionTitle>{s.payments.receiptPreview}</PosSectionTitle>
          {check ? (
            <ReceiptPreview ctrl={ctrl} title={check.tableLabel ?? "—"} lines={receiptLines} totals={totals} tipCents={tipCents} />
          ) : (
            <p className="text-sm text-[var(--pos-text-dim)]">{s.payments.pickCheck}</p>
          )}
        </PosCard>
      </div>

      {/* Action row */}
      <div className="grid shrink-0 grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-6">
        <PosButton disabled={!check} onClick={resetPaymentEditing}>
          <PosIcon name="pencil" /> {s.payments.editPayment}
        </PosButton>
        <PosButton
          disabled={!check}
          onClick={() =>
            check &&
            ctrl.openReceipt({ title: check.tableLabel ?? "—", lines: receiptLines, totals, tipCents })
          }
        >
          <PosIcon name="printer" /> {s.payments.printReceipt}
        </PosButton>
        <PosButton disabled={!check} onClick={() => ctrl.toastErr(s.tables.comingSoon)}>
          <PosIcon name="receipt" /> {s.payments.eInvoice}
        </PosButton>
        <PosButton
          variant="gold"
          className="min-h-12"
          disabled={!check || ctrl.busy || check.items.length === 0 || (method === "multi" && remainingCents !== 0)}
          onClick={() => void complete()}
        >
          <PosIcon name="check" /> {ctrl.busy ? s.payments.completing : s.payments.completePayment}
        </PosButton>
        <PosButton
          disabled={!check}
          onClick={() => {
            ctrl.setPayCheckId(null);
            ctrl.setDiscountPercent(0);
            setTipPercent(0);
            setSplitMode(null);
            setPaymentLines([]);
            setAllocationAmount("");
            setEditingPayment(false);
          }}
        >
          <PosIcon name="clock" /> {s.payments.cancelTransaction}
        </PosButton>
        <PosButton variant="danger" disabled={!check || ctrl.busy} onClick={() => check && void ctrl.voidCheck(check.id)}>
          <PosIcon name="close" /> {s.payments.closeBill}
        </PosButton>
      </div>
    </div>
  );
}

function SplitTile({
  icon,
  label,
  hint,
  active,
  onClick,
}: {
  icon: string;
  label: string;
  hint: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "flex w-full items-center gap-3 rounded-xl border px-3 py-3 text-left transition",
        active
          ? "border-[var(--pos-border-active)] bg-[image:var(--pos-active-bg)] shadow-[var(--pos-active-shadow)]"
          : "border-[var(--pos-border)] bg-[var(--pos-card)]/50 hover:border-[var(--pos-border-strong)]",
      )}
    >
      <PosIcon name={icon} className="h-5 w-5 shrink-0 text-[var(--pos-accent)]" />
      <span className="min-w-0">
        <span className={cn("block text-sm font-semibold", active ? "text-[var(--pos-accent-text)]" : "text-[var(--pos-text)]")}>{label}</span>
        <span className="block truncate text-[11px] text-[var(--pos-text-dim)]">{hint}</span>
      </span>
    </button>
  );
}
