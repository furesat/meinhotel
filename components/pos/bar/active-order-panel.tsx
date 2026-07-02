"use client";

// Right-hand "Aktif Sipariş" panel: cart lines with quantity steppers, totals
// (subtotal / service / VAT / total) and the send / print / room / cancel
// actions. Shared by the order screen and the product detail screen.

import { PosButton, PosCard, PosRow, ProductGlyph } from "@/components/pos/bar/primitives";
import { PosIcon } from "@/components/pos/bar/icons";
import type { BarPosController } from "@/components/pos/bar/bar-pos-app";

export function ActiveOrderPanel({ ctrl }: { ctrl: BarPosController }) {
  const { s, cart, cartTotals, money } = ctrl;

  return (
    <PosCard glow className="flex h-full min-h-0 flex-col">
      <div className="border-b border-[var(--pos-border)] px-4 py-3.5">
        <div className="flex items-center justify-between gap-2">
        <h2 className="text-base font-semibold text-[var(--pos-text)]">{s.order.activeOrder}</h2>
        <button
          type="button"
          onClick={() => {
            const name = window.prompt(s.order.chooseTable, ctrl.cartTableName ?? "");
            if (name != null) ctrl.setCartTableName(name.trim() || null);
          }}
          className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-sm font-semibold text-[var(--pos-accent-text)] transition hover:bg-[var(--pos-accent-bg)]"
        >
          {ctrl.cartTableName ? ctrl.cartTableName : s.order.noTable}
          <PosIcon name="table" />
        </button>
        </div>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {s.order.quickLabels.map((label) => (
            <button key={label} type="button" onClick={() => ctrl.setCartTableName(label)} className="rounded-full border border-[var(--pos-border)] px-2.5 py-1 text-[11px] font-semibold text-[var(--pos-text-dim)] transition hover:border-[var(--pos-border-active)] hover:text-[var(--pos-accent-text)]">
              {label}
            </button>
          ))}
          <button type="button" onClick={() => { const label = window.prompt(s.order.customSaleLabel, ctrl.cartTableName ?? s.order.walkIn); if (label != null) ctrl.setCartTableName(label.trim() || s.order.walkIn); }} className="rounded-full border border-[var(--pos-accent-border)] bg-[var(--pos-accent-bg)] px-2.5 py-1 text-[11px] font-semibold text-[var(--pos-accent-text)]">
            + {s.order.customSaleLabel}
          </button>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-auto px-3 py-2">
        {cart.length === 0 ? (
          <p className="px-1 py-6 text-center text-sm text-[var(--pos-text-dim)]">{s.order.empty}</p>
        ) : (
          <ul className="divide-y divide-[var(--pos-border)]">
            {cart.map((line) => (
              <li key={line.key} className="flex items-center gap-2.5 py-2.5">
                <ProductGlyph icon={line.product.icon} className="h-11 w-11 shrink-0 text-xl" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-[var(--pos-text)]">{line.product.name}</p>
                  {line.modifierLabels.length > 0 || line.note ? (
                    <p className="truncate text-[11px] text-[var(--pos-text-dim)]">
                      {[...line.modifierLabels, line.note].filter(Boolean).join(" · ")}
                    </p>
                  ) : null}
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    aria-label={`${s.order.quantity} −`}
                    onClick={() => ctrl.updateQuantity(line.key, line.quantity - 1)}
                    className="flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--pos-border)] text-base font-semibold text-[var(--pos-text-dim)] transition hover:border-[var(--pos-border-active)] hover:text-[var(--pos-accent-text)]"
                  >
                    −
                  </button>
                  <span className="w-6 text-center text-sm font-semibold tabular-nums">{line.quantity}</span>
                  <button
                    type="button"
                    aria-label={`${s.order.quantity} +`}
                    onClick={() => ctrl.updateQuantity(line.key, line.quantity + 1)}
                    className="flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--pos-border)] text-base font-semibold text-[var(--pos-text-dim)] transition hover:border-[var(--pos-border-active)] hover:text-[var(--pos-accent-text)]"
                  >
                    +
                  </button>
                </div>
                <span className="w-[4.6rem] shrink-0 text-right text-sm font-semibold tabular-nums text-[var(--pos-text)]">
                  {money(Math.round(line.unitPriceCents * line.quantity))}
                </span>
                <button
                  type="button"
                  aria-label={s.order.remove}
                  onClick={() => ctrl.removeLine(line.key)}
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--pos-text-faint)] transition hover:bg-[var(--pos-red-soft)] hover:text-[var(--pos-red)]"
                >
                  ✕
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="space-y-1.5 border-t border-[var(--pos-border)] px-4 py-3">
        <PosRow label={s.order.subtotal} value={money(cartTotals.itemsGrossCents)} />
        <PosRow label={`${s.order.serviceCharge} (%${ctrl.serviceRatePercent})`} value={money(cartTotals.serviceCents)} />
        {cartTotals.discountCents > 0 ? (
          <PosRow label={`${s.payments.discount} (%${ctrl.discountPercent})`} value={`−${money(cartTotals.discountCents)}`} tone="red" />
        ) : null}
        <PosRow
          label={cartTotals.dominantRate != null ? `${s.order.vat} (%${cartTotals.dominantRate})` : s.order.vat}
          value={money(cartTotals.vatCents)}
        />
        <div className="flex items-center justify-between border-t border-[var(--pos-border)] pt-2">
          <span className="text-base font-semibold">{s.order.total}</span>
          <span className="bar-pos-serif text-2xl font-semibold tabular-nums text-[var(--pos-accent-text)]">
            {money(cartTotals.totalCents)}
          </span>
        </div>
      </div>

      <div className="grid gap-2 border-t border-[var(--pos-border)] px-4 py-3.5">
        <PosButton variant="gold" disabled={cart.length === 0 || ctrl.busy} onClick={() => void ctrl.sendOrder()} className="min-h-12 text-base">
          <PosIcon name="send" /> {ctrl.busy ? s.order.sending : s.order.send}
        </PosButton>
        <div className="grid grid-cols-2 gap-2">
          <PosButton
            disabled={cart.length === 0}
            onClick={() =>
              ctrl.openReceipt({
                title: ctrl.cartTableName ?? s.order.walkIn,
                lines: cart.map((line) => ({
                  description: line.product.name,
                  quantity: line.quantity,
                  totalCents: Math.round(line.unitPriceCents * line.quantity),
                })),
                totals: cartTotals,
              })
            }
          >
            <PosIcon name="printer" /> {s.order.print}
          </PosButton>
          <PosButton disabled={cart.length === 0 || ctrl.busy} onClick={() => void ctrl.sendOrderToRoom()}>
            <PosIcon name="bell" /> {s.order.chargeRoom}
          </PosButton>
        </div>
        <PosButton
          variant="danger"
          disabled={cart.length === 0 || ctrl.busy}
          onClick={() => {
            if (window.confirm(s.order.confirmCancel)) ctrl.clearCart();
          }}
        >
          ✕ {s.order.cancel}
        </PosButton>
      </div>
    </PosCard>
  );
}
