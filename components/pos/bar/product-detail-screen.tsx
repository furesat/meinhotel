"use client";

// Ürün Detayı screen: large product visual + facts on the left, modifier
// groups (Özelleştir) in the middle, active order on the right, upsell row at
// the bottom — matching the reference layout.

import { useMemo, useState } from "react";
import { getDemoUpsellNames, getModifierGroups } from "@/lib/pos/bar-demo";
import type { BarPosProduct } from "@/lib/pos/bar-types";
import { PosBadge, PosButton, PosCard, PosChip, ProductGlyph } from "@/components/pos/bar/primitives";
import { PosIcon } from "@/components/pos/bar/icons";
import { ActiveOrderPanel } from "@/components/pos/bar/active-order-panel";
import type { BarPosController } from "@/components/pos/bar/bar-pos-app";

export function ProductDetailScreen({ ctrl, product }: { ctrl: BarPosController; product: BarPosProduct }) {
  const { s, money, data } = ctrl;
  const currency = data.hotel.currency;
  const groups = useMemo(() => product.demo ? getModifierGroups(s, product.category, currency) : [], [s, product.category, product.demo, currency]);
  const [selection, setSelection] = useState<Record<string, string>>(() =>
    Object.fromEntries(groups.map((group) => [group.id, group.defaultOptionId])),
  );
  const [note, setNote] = useState("");
  const [quantity, setQuantity] = useState(1);

  const chosen = groups
    .map((group) => {
      const option = group.options.find((candidate) => candidate.id === (selection[group.id] ?? group.defaultOptionId));
      return option ? { group, option } : null;
    })
    .filter((entry): entry is NonNullable<typeof entry> => entry != null);

  const deltaCents = chosen.reduce((sum, entry) => sum + entry.option.priceDeltaCents, 0);
  const unitPriceCents = product.priceCents + deltaCents;

  const modifierLabels = chosen
    .filter((entry) => entry.option.id !== entry.group.defaultOptionId)
    .map((entry) =>
      entry.option.priceDeltaCents > 0 ? `${entry.group.label}: ${entry.option.label}` : `${entry.group.label}: ${entry.option.label}`,
    );

  const upsells = useMemo(() => {
    const byName = new Map(ctrl.data.products.map((candidate) => [candidate.name, candidate]));
    const picked = getDemoUpsellNames(ctrl.data.language).map((name) => byName.get(name)).filter((candidate): candidate is BarPosProduct => Boolean(candidate));
    const fallback = ctrl.data.products.filter((candidate) => candidate.id !== product.id && candidate.category !== product.category);
    const result = picked.filter((candidate) => candidate.id !== product.id);
    for (const candidate of fallback) {
      if (result.length >= 3) break;
      if (!result.includes(candidate)) result.push(candidate);
    }
    return result.slice(0, 3);
  }, [ctrl.data.language, ctrl.data.products, product]);

  function addAndClose() {
    ctrl.addToCart(product, { quantity, note, modifierLabels, unitPriceCents });
    ctrl.closeProductDetail();
  }

  return (
    <div className="grid h-full min-h-0 gap-3 xl:grid-cols-[1fr_minmax(330px,390px)]">
      <div className="pms-touch-scroll min-h-0 overflow-auto pr-0.5">
        <div className="grid gap-3 lg:grid-cols-[minmax(280px,340px)_1fr]">
          {/* Left column: visual + facts */}
          <PosCard className="p-4">
            <button
              type="button"
              onClick={ctrl.closeProductDetail}
              className="mb-3 inline-flex items-center gap-1.5 rounded-lg border border-[var(--pos-border)] px-3 py-1.5 text-sm text-[var(--pos-text-dim)] transition hover:border-[var(--pos-border-active)] hover:text-[var(--pos-accent-text)]"
            >
              <PosIcon name="chevronLeft" className="h-4 w-4" /> {s.product.back}
            </button>
            <ProductGlyph icon={product.icon} className="h-56 w-full text-7xl" />
            <h2 className="bar-pos-serif mt-4 text-2xl text-[var(--pos-text)]">{product.name}</h2>
            <p className="mt-1 text-xl font-semibold tabular-nums text-[var(--pos-accent-text)]">{money(product.priceCents)}</p>
            {product.description ? <p className="mt-2 text-sm leading-relaxed text-[var(--pos-text-dim)]">{product.description}</p> : null}

            <dl className="mt-4 space-y-2 border-t border-[var(--pos-border)] pt-3 text-sm">
              <FactRow icon="clock" label={s.product.prepTime} value={product.prepMinutes != null ? `${product.prepMinutes} ${s.product.minutes}` : "—"} />
              <FactRow icon="portion" label={s.product.portion} value={product.portion ?? "—"} />
              <FactRow icon="tag" label={s.product.category} value={s.categories[product.category]} />
              <FactRow icon="list" label={s.product.ingredients} value={product.ingredients ?? "—"} />
              <FactRow icon="alert" label={s.product.allergens} value={product.allergens ?? s.product.notVerified} />
              <div className="flex items-center justify-between gap-3">
                <dt className="flex items-center gap-2 text-[var(--pos-text-dim)]">
                  <PosIcon name="box" className="h-4 w-4 text-[var(--pos-text-faint)]" /> {s.product.stockStatus}
                </dt>
                <dd className="flex items-center gap-1.5 font-medium text-[var(--pos-text-dim)]">
                  {s.product.notVerified}
                </dd>
              </div>
              <FactRow icon="sparkle" label={s.product.pairing} value={product.pairing ?? "—"} />
            </dl>
          </PosCard>

          {/* Middle column: customization */}
          <PosCard className="p-4">
            <h3 className="mb-3 text-base font-semibold text-[var(--pos-text)]">{s.product.customize}</h3>
            {groups.length === 0 ? (
              <p className="text-sm text-[var(--pos-text-dim)]">—</p>
            ) : (
              <div className="space-y-4">
                {groups.map((group) => (
                  <div key={group.id}>
                    <p className="mb-1.5 text-[13px] font-medium text-[var(--pos-text-dim)]">{group.label}</p>
                    <div className="flex flex-wrap gap-1.5">
                      {group.options.map((option) => (
                        <PosChip
                          key={option.id}
                          active={(selection[group.id] ?? group.defaultOptionId) === option.id}
                          onClick={() => setSelection((current) => ({ ...current, [group.id]: option.id }))}
                        >
                          {option.label}
                          {option.priceDeltaCents > 0 ? (
                            <span className="ml-1 tabular-nums text-[var(--pos-accent-text)]">(+{money(option.priceDeltaCents)})</span>
                          ) : null}
                        </PosChip>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="mt-4 border-t border-[var(--pos-border)] pt-3">
              <p className="mb-1.5 text-[13px] font-medium text-[var(--pos-text-dim)]">{s.product.addNote}</p>
              <textarea
                value={note}
                onChange={(event) => setNote(event.target.value)}
                rows={2}
                maxLength={120}
                placeholder={s.product.notePlaceholder}
                className="w-full rounded-xl border p-2.5 text-sm outline-none focus:border-[var(--pos-border-active)]"
              />
              <p className="mt-0.5 text-right text-[10px] tabular-nums text-[var(--pos-text-faint)]">{note.length}/120</p>
            </div>

            <div className="mt-2 flex items-center gap-3">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  aria-label={`${s.order.quantity} −`}
                  onClick={() => setQuantity((value) => Math.max(1, value - 1))}
                  className="flex h-11 w-11 items-center justify-center rounded-xl border border-[var(--pos-border)] text-lg font-semibold text-[var(--pos-text-dim)] transition hover:border-[var(--pos-border-active)] hover:text-[var(--pos-accent-text)]"
                >
                  −
                </button>
                <span className="w-9 text-center text-base font-semibold tabular-nums">{quantity}</span>
                <button
                  type="button"
                  aria-label={`${s.order.quantity} +`}
                  onClick={() => setQuantity((value) => value + 1)}
                  className="flex h-11 w-11 items-center justify-center rounded-xl border border-[var(--pos-border)] text-lg font-semibold text-[var(--pos-text-dim)] transition hover:border-[var(--pos-border-active)] hover:text-[var(--pos-accent-text)]"
                >
                  +
                </button>
              </div>
              <PosButton variant="gold" onClick={addAndClose} className="min-h-12 flex-1 text-base">
                ＋ {s.product.addToOrder}
                <span className="tabular-nums">{money(unitPriceCents * quantity)}</span>
              </PosButton>
            </div>
          </PosCard>
        </div>

        {/* Upsell row */}
        {upsells.length > 0 ? (
          <PosCard className="mt-3 p-4">
            <h3 className="mb-3 text-sm font-semibold text-[var(--pos-text)]">{s.product.goesWith}</h3>
            <div className="grid gap-2 sm:grid-cols-3">
              {upsells.map((candidate) => (
                <div
                  key={candidate.id}
                  className="flex items-center gap-3 rounded-xl border border-[var(--pos-border)] bg-[var(--pos-card)]/60 p-2.5"
                >
                  <ProductGlyph icon={candidate.icon} className="h-12 w-12 shrink-0 text-2xl" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-[var(--pos-text)]">{candidate.name}</p>
                    <p className="text-xs font-semibold tabular-nums text-[var(--pos-accent-text)]">{money(candidate.priceCents)}</p>
                  </div>
                  <button
                    type="button"
                    aria-label={`${candidate.name} ＋`}
                    onClick={() => ctrl.addToCart(candidate)}
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[var(--pos-border-strong)] text-base font-semibold text-[var(--pos-accent-text)] transition hover:bg-[var(--pos-accent-bg)]"
                  >
                    +
                  </button>
                </div>
              ))}
            </div>
          </PosCard>
        ) : null}

        {ctrl.data.productsAreDemo ? (
          <div className="mt-3">
            <PosBadge tone="dim">{s.demoBadge}</PosBadge>
          </div>
        ) : null}
      </div>

      <div className="min-h-0">
        <ActiveOrderPanel ctrl={ctrl} />
      </div>
    </div>
  );
}

function FactRow({ icon, label, value }: { icon: string; label: string; value: string }) {
  return (
    <div className="flex items-start justify-between gap-3">
      <dt className="flex shrink-0 items-center gap-2 text-[var(--pos-text-dim)]">
        <PosIcon name={icon} className="h-4 w-4 text-[var(--pos-text-faint)]" /> {label}
      </dt>
      <dd className="min-w-0 text-right font-medium text-[var(--pos-text)]">{value}</dd>
    </div>
  );
}
