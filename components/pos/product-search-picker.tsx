"use client";

import { useMemo, useState } from "react";
import { formatMoneyCents } from "@/lib/invoices/money";

export type PickerProduct = {
  id: string;
  code?: string | null;
  name?: string | null;
  price_gross_cents: number;
};

/**
 * Tap-to-select product picker used by both the folio "sell article" form and
 * the POS "add item" form: a search box narrows a button grid, tapping a
 * product reveals a quantity stepper. Replaces the old plain <select>, which
 * forced staff to scroll a long alphabetical list to find one item.
 */
export function ProductSearchPicker({
  products,
  currency,
  locale,
  productId,
  quantity,
  onProductChange,
  onQuantityChange,
  searchPlaceholder,
  emptyLabel,
  changeProductLabel,
}: {
  products: PickerProduct[];
  currency: string;
  locale?: string;
  productId: string;
  quantity: number;
  onProductChange: (id: string) => void;
  onQuantityChange: (quantity: number) => void;
  searchPlaceholder: string;
  emptyLabel: string;
  changeProductLabel: string;
}) {
  const [query, setQuery] = useState("");
  const selected = useMemo(() => products.find((p) => p.id === productId), [products, productId]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return products.slice(0, 8);
    return products
      .filter((p) => `${p.code ?? ""} ${p.name ?? ""}`.toLowerCase().includes(q))
      .slice(0, 8);
  }, [products, query]);

  if (selected) {
    return (
      <div className="flex items-center justify-between gap-2 rounded-xl border bg-blue-50 px-3 py-2">
        <div className="min-w-0">
          <p className="truncate text-sm font-medium">{[selected.code, selected.name].filter(Boolean).join(" · ")}</p>
          <p className="text-xs text-muted-foreground">{formatMoneyCents(selected.price_gross_cents, currency, locale)}</p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <QuantityStepper value={quantity} onChange={onQuantityChange} />
          <button
            type="button"
            onClick={() => onProductChange("")}
            className="rounded-lg px-2 py-1 text-xs text-muted-foreground hover:bg-white"
          >
            {changeProductLabel}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="grid gap-2">
      <input
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
            e.preventDefault();
            if (filtered[0]) onProductChange(filtered[0].id);
          }
        }}
        placeholder={searchPlaceholder}
        aria-label={searchPlaceholder}
        className="h-10 rounded-xl border px-3 text-sm"
      />
      <div className="grid max-h-56 gap-1 overflow-y-auto rounded-xl border p-1 sm:grid-cols-2">
        {filtered.length === 0 ? (
          <p className="col-span-full p-2 text-xs text-muted-foreground">{emptyLabel}</p>
        ) : (
          filtered.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => onProductChange(p.id)}
              className="flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left text-sm hover:border-blue-400 hover:bg-blue-50"
            >
              <span className="truncate">{[p.code, p.name].filter(Boolean).join(" · ")}</span>
              <span className="shrink-0 font-medium tabular-nums">{formatMoneyCents(p.price_gross_cents, currency, locale)}</span>
            </button>
          ))
        )}
      </div>
    </div>
  );
}

export function QuantityStepper({ value, onChange }: { value: number; onChange: (value: number) => void }) {
  return (
    <div className="flex items-center gap-1">
      <button
        type="button"
        onClick={() => onChange(Math.max(0.01, round2(value - 1)))}
        className="flex h-8 w-8 items-center justify-center rounded-lg border text-sm font-semibold hover:bg-slate-100"
      >
        −
      </button>
      <span className="w-8 text-center text-sm font-medium tabular-nums">{value}</span>
      <button
        type="button"
        onClick={() => onChange(round2(value + 1))}
        className="flex h-8 w-8 items-center justify-center rounded-lg border text-sm font-semibold hover:bg-slate-100"
      >
        +
      </button>
    </div>
  );
}

function round2(n: number) {
  return Math.round(n * 100) / 100;
}
