"use client";

// Sipariş screen: category tabs + product card grid on the left, active order
// panel on the right. Tapping a card adds it to the cart; the ⓘ corner (or a
// long press-like second control) opens the product detail screen.

import { useMemo, useState } from "react";
import { cn } from "@/lib/utils";
import { BAR_POS_CATEGORIES, type BarPosCategoryKey, type BarPosProduct } from "@/lib/pos/bar-types";
import { PosBadge, PosChip, ProductGlyph } from "@/components/pos/bar/primitives";
import { PosIcon } from "@/components/pos/bar/icons";
import { ActiveOrderPanel } from "@/components/pos/bar/active-order-panel";
import type { BarPosController } from "@/components/pos/bar/bar-pos-app";

export function OrderScreen({ ctrl }: { ctrl: BarPosController }) {
  const { s, data } = ctrl;
  const [category, setCategory] = useState<BarPosCategoryKey>("cocktails");

  const visibleCategories = useMemo(
    () => BAR_POS_CATEGORIES.filter((key) => (data.categoryCounts[key] ?? 0) > 0),
    [data.categoryCounts],
  );
  const activeCategory = visibleCategories.includes(category) ? category : (visibleCategories[0] ?? "cocktails");

  const query = ctrl.searchQuery.trim().toLocaleLowerCase("tr");
  const products = useMemo(() => {
    if (query) {
      return data.products.filter((product) => `${product.code ?? ""} ${product.name}`.toLocaleLowerCase("tr").includes(query));
    }
    return data.products.filter((product) => product.category === activeCategory);
  }, [data.products, activeCategory, query]);

  return (
    <div className="grid h-full min-h-0 gap-3 xl:grid-cols-[1fr_minmax(330px,390px)]">
      <div className="flex min-h-0 flex-col gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {visibleCategories.map((key) => (
            <PosChip key={key} active={!query && key === activeCategory} onClick={() => setCategory(key)}>
              {s.categories[key]}
            </PosChip>
          ))}
          {data.productsAreDemo ? <PosBadge tone="dim" className="ml-auto">{s.demoBadge}</PosBadge> : null}
        </div>

        <div className="pms-touch-scroll min-h-0 flex-1 overflow-auto pb-1 pr-0.5">
          {products.length === 0 ? (
            <p className="p-6 text-center text-sm text-[var(--pos-text-dim)]">{s.order.noProducts}</p>
          ) : (
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 2xl:grid-cols-4">
              {products.map((product) => (
                <ProductCard key={product.id} ctrl={ctrl} product={product} />
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="min-h-0">
        <ActiveOrderPanel ctrl={ctrl} />
      </div>
    </div>
  );
}

export function ProductCard({ ctrl, product, compact }: { ctrl: BarPosController; product: BarPosProduct; compact?: boolean }) {
  const { s, money } = ctrl;
  return (
    <div
      className={cn(
        "group relative rounded-2xl border border-[var(--pos-border)] bg-[image:var(--pos-card-surface)] p-2.5 shadow-[var(--pos-card-shadow)] transition-all duration-150 hover:-translate-y-0.5 hover:border-[var(--pos-border-active)] hover:shadow-[var(--pos-card-shadow-glow)]",
        compact && "p-2",
      )}
    >
      <button
        type="button"
        onClick={() => ctrl.addToCart(product)}
        className="block w-full text-left"
        aria-label={`${product.name} — ${money(product.priceCents)}`}
      >
        <ProductGlyph icon={product.icon} className={cn("w-full", compact ? "h-16 text-3xl" : "h-28 text-4xl sm:h-32")} />
        <p className={cn("mt-2 truncate text-center font-medium text-[var(--pos-text)]", compact ? "text-xs" : "text-sm")}>{product.name}</p>
        <p className={cn("text-center font-semibold tabular-nums text-[var(--pos-gold-strong)]", compact ? "text-xs" : "text-sm")}>
          {money(product.priceCents)}
        </p>
      </button>
      {product.popular ? (
        <span aria-hidden className="absolute left-2.5 top-2.5 text-[var(--pos-gold-strong)] drop-shadow-[0_2px_6px_rgba(0,0,0,0.7)]">
          <PosIcon name="starFill" className="h-4 w-4" />
        </span>
      ) : null}
      {!compact ? (
        <button
          type="button"
          onClick={() => ctrl.openProductDetail(product)}
          aria-label={`${product.name} — ${s.product.customize}`}
          className="absolute right-2 top-2 flex h-8 w-8 items-center justify-center rounded-full border border-[var(--pos-border)] bg-[var(--pos-panel)]/90 text-[var(--pos-text-dim)] opacity-80 backdrop-blur transition hover:border-[var(--pos-border-active)] hover:text-[var(--pos-gold-strong)] group-hover:opacity-100"
        >
          <PosIcon name="info" className="h-4 w-4" />
        </button>
      ) : null}
    </div>
  );
}
