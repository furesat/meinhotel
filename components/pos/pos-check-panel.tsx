"use client";

import { useAppLanguage } from "@/components/i18n/language-context";
import { translateActionMessage } from "@/lib/messages/action-messages";
import { useMemo, useRef, useState } from "react";
import { formatMoneyCents } from "@/lib/invoices/money";
import { posCheckTotals, posLineGross } from "@/lib/pos/totals";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/submit-button";
import type { PosStrings } from "@/lib/pos-i18n";
import {
  quickAddPosItemFromProduct,
  quickAddPosItemManual,
  quickRemovePosItem,
  quickUpdatePosItemQuantity,
  settlePosCheckAction,
  voidPosCheckAction,
  type PosQuickItem,
  type PosQuickResult,
} from "@/server/actions/pos";

export type PanelProduct = {
  id: string;
  code: string | null;
  name: string | null;
  price_gross_cents: number;
  tax_rate_percent: number;
};

export type PanelRoomOption = { id: string; label: string };

/**
 * Interactive POS check: tapping a product adds it to the check instantly and
 * quantity changes apply in place, while the server sync runs in the
 * background through a serialized queue. This replaces the previous
 * form-per-click layout where every tap cost a full server round-trip.
 */
export function PosCheckPanel({
  checkId,
  currency,
  initialItems,
  products,
  rooms,
  linkedReservationId,
  strings: s,
}: {
  checkId: string;
  currency: string;
  initialItems: PosQuickItem[];
  products: PanelProduct[];
  rooms: PanelRoomOption[];
  linkedReservationId: string | null;
  strings: PosStrings;
}) {
  const language = useAppLanguage();
  const [items, setItems] = useState<PosQuickItem[]>(() => normalizeItems(initialItems));
  const [error, setError] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(0);
  const [closing, setClosing] = useState<"" | "room" | "cash" | "card" | "void">("");
  const [reservationId, setReservationId] = useState(linkedReservationId ?? "");

  const itemsRef = useRef(items);
  const queueRef = useRef<Promise<void>>(Promise.resolve());
  const pendingOpsRef = useRef(0);
  const serverItemsRef = useRef<PosQuickItem[] | null>(null);
  const idMapRef = useRef(new Map<string, string>());
  const qtyTimersRef = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const pendingQtyRef = useRef(new Map<string, number>());
  const tempSeqRef = useRef(0);

  const money = (cents: number) => formatMoneyCents(cents, currency);
  const totals = useMemo(() => posCheckTotals(items), [items]);
  const busy = syncing > 0;

  function applyItems(next: PosQuickItem[]) {
    itemsRef.current = next;
    setItems(next);
  }

  function resolveId(id: string) {
    return idMapRef.current.get(id) ?? id;
  }

  function enqueue(op: () => Promise<PosQuickResult>) {
    pendingOpsRef.current += 1;
    setSyncing((n) => n + 1);
    queueRef.current = queueRef.current
      .then(op)
      .then((result) => {
        if (result.ok) {
          serverItemsRef.current = normalizeItems(result.items);
        } else {
          setError(translateActionMessage(result.error, language));
        }
      })
      .catch(() => setError(s.syncError))
      .finally(() => {
        pendingOpsRef.current -= 1;
        setSyncing((n) => n - 1);
        // Adopt the server's item list only once nothing else is in flight, so
        // a reconcile never overwrites a newer optimistic change.
        if (pendingOpsRef.current === 0 && qtyTimersRef.current.size === 0 && serverItemsRef.current) {
          applyItems(serverItemsRef.current);
          serverItemsRef.current = null;
        }
      });
  }

  function addProduct(product: PanelProduct) {
    const existing = itemsRef.current.find((it) => it.product_id === product.id);
    if (existing) {
      changeQuantity(existing.id, Number(existing.quantity) + 1);
      return;
    }
    const tempId = `temp-${++tempSeqRef.current}`;
    const optimistic: PosQuickItem = {
      id: tempId,
      product_id: product.id,
      description: [product.code, product.name].filter(Boolean).join(" · ") || product.name || "",
      quantity: 1,
      unit_price_gross_cents: product.price_gross_cents,
      tax_rate_percent: product.tax_rate_percent,
      line_gross_cents: product.price_gross_cents,
      created_at: new Date().toISOString(),
    };
    applyItems([...itemsRef.current, optimistic]);
    enqueue(async () => {
      const result = await quickAddPosItemFromProduct({ check_id: checkId, product_id: product.id, quantity: 1 });
      if (result.ok && result.addedItemId) idMapRef.current.set(tempId, result.addedItemId);
      else if (!result.ok) dropOptimisticItem(tempId);
      return result;
    });
  }

  function addManual(input: { description: string; quantity: string; unit_price: string; tax_rate_percent: string }) {
    const tempId = `temp-${++tempSeqRef.current}`;
    const qty = Number(input.quantity.replace(",", ".")) || 1;
    const unitCents = displayToCents(input.unit_price) ?? 0;
    const optimistic: PosQuickItem = {
      id: tempId,
      product_id: null,
      description: input.description,
      quantity: qty,
      unit_price_gross_cents: unitCents,
      tax_rate_percent: Number(input.tax_rate_percent) || 0,
      line_gross_cents: Math.round(unitCents * qty),
      created_at: new Date().toISOString(),
    };
    applyItems([...itemsRef.current, optimistic]);
    enqueue(async () => {
      const result = await quickAddPosItemManual({ check_id: checkId, ...input });
      if (result.ok && result.addedItemId) idMapRef.current.set(tempId, result.addedItemId);
      else if (!result.ok) dropOptimisticItem(tempId);
      return result;
    });
  }

  function dropOptimisticItem(tempId: string) {
    const timer = qtyTimersRef.current.get(tempId);
    if (timer) clearTimeout(timer);
    qtyTimersRef.current.delete(tempId);
    pendingQtyRef.current.delete(tempId);
    applyItems(itemsRef.current.filter((it) => it.id !== tempId));
  }

  function changeQuantity(itemId: string, quantity: number) {
    const q = Math.max(0.01, Math.round(quantity * 100) / 100);
    applyItems(
      itemsRef.current.map((it) =>
        it.id === itemId ? { ...it, quantity: q, line_gross_cents: Math.round(it.unit_price_gross_cents * q) } : it,
      ),
    );
    pendingQtyRef.current.set(itemId, q);
    const timers = qtyTimersRef.current;
    const prev = timers.get(itemId);
    if (prev) clearTimeout(prev);
    timers.set(itemId, setTimeout(() => flushQtySync(itemId), 350));
  }

  function flushQtySync(itemId: string) {
    const timers = qtyTimersRef.current;
    const timer = timers.get(itemId);
    if (timer) clearTimeout(timer);
    timers.delete(itemId);
    const q = pendingQtyRef.current.get(itemId);
    pendingQtyRef.current.delete(itemId);
    if (q == null) return;
    enqueue(() => quickUpdatePosItemQuantity({ check_id: checkId, item_id: resolveId(itemId), quantity: q }));
  }

  function removeItem(itemId: string) {
    const timer = qtyTimersRef.current.get(itemId);
    if (timer) clearTimeout(timer);
    qtyTimersRef.current.delete(itemId);
    pendingQtyRef.current.delete(itemId);
    applyItems(itemsRef.current.filter((it) => it.id !== itemId));
    enqueue(() => quickRemovePosItem({ check_id: checkId, item_id: resolveId(itemId) }));
  }

  async function flushAll() {
    for (const itemId of Array.from(pendingQtyRef.current.keys())) flushQtySync(itemId);
    await queueRef.current;
  }

  async function close(method: "room" | "cash" | "card" | "void") {
    if (closing) return;
    if (method === "void" && !window.confirm(s.confirmVoid)) return;
    setClosing(method);
    setError(null);
    try {
      await flushAll();
      const formData = new FormData();
      formData.set("check_id", checkId);
      if (method === "void") {
        await voidPosCheckAction(formData);
      } else {
        formData.set("method", method);
        if (method === "room") formData.set("reservation_id", reservationId);
        await settlePosCheckAction(formData);
      }
    } catch {
      setError(s.syncError);
      setClosing("");
    }
  }

  const canSettle = items.length > 0 && !closing;

  return (
    <div className="grid items-start gap-4 lg:grid-cols-[1fr_24rem]">
      {error ? (
        <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800 lg:col-span-2" role="alert">
          {error}
        </div>
      ) : null}

      {/* Product grid: one tap adds the article to the check. */}
      <div className="space-y-3 rounded-2xl border bg-white p-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-semibold">{s.addItem}</h2>
          <p className="text-xs text-muted-foreground">{s.tapToAdd}</p>
        </div>
        <ProductTapGrid products={products} currency={currency} onTap={addProduct} strings={s} />
        <ManualItemForm strings={s} onAdd={addManual} />
      </div>

      {/* The check: items, totals, settlement. */}
      <div className="space-y-3 lg:sticky lg:top-4">
        <div className="space-y-3 rounded-2xl border bg-white p-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-semibold">{s.items}</h2>
            {busy ? (
              <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <Spinner className="" /> {s.saving}
              </span>
            ) : null}
          </div>
          {items.length === 0 ? (
            <p className="text-sm text-muted-foreground">{s.noItems}</p>
          ) : (
            <div className="divide-y">
              {items.map((it) => {
                const qty = Number(it.quantity);
                return (
                  <div key={it.id} className="flex items-center justify-between gap-2 py-2 text-sm">
                    <div className="min-w-0">
                      <p className="truncate font-medium">{it.description}</p>
                      <p className="text-xs text-muted-foreground">
                        {money(it.unit_price_gross_cents)}
                        {Number(it.tax_rate_percent) > 0 ? ` · ${s.tax} ${Number(it.tax_rate_percent)}%` : ""}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() => changeQuantity(it.id, qty - 1)}
                        disabled={qty <= 1}
                        aria-label={`${s.quantity} −`}
                        className="flex h-8 w-8 items-center justify-center rounded-lg border text-sm font-semibold hover:bg-slate-100 disabled:opacity-40"
                      >
                        −
                      </button>
                      <span className="w-7 text-center tabular-nums">{qty}</span>
                      <button
                        type="button"
                        onClick={() => changeQuantity(it.id, qty + 1)}
                        aria-label={`${s.quantity} +`}
                        className="flex h-8 w-8 items-center justify-center rounded-lg border text-sm font-semibold hover:bg-slate-100"
                      >
                        +
                      </button>
                      <span className="w-20 text-right font-semibold tabular-nums">{money(posLineGross(it))}</span>
                      <button
                        type="button"
                        onClick={() => removeItem(it.id)}
                        aria-label={s.remove}
                        className="flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-red-50 hover:text-red-600"
                      >
                        ✕
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
          <div className="grid gap-1 border-t pt-3 text-sm">
            <TotalsRow label={s.net} value={money(totals.netCents)} />
            <TotalsRow label={s.tax} value={money(totals.taxCents)} />
            <TotalsRow label={s.total} value={money(totals.grossCents)} strong />
          </div>
        </div>

        <div className="space-y-2 rounded-2xl border bg-white p-4">
          <h2 className="font-semibold">{s.settle}</h2>
          <select
            value={reservationId}
            onChange={(e) => setReservationId(e.target.value)}
            aria-label={s.linkRoom}
            className="h-10 w-full rounded-xl border bg-white px-3 text-sm"
          >
            <option value="">{s.noRoom}</option>
            {rooms.map((room) => (
              <option key={room.id} value={room.id}>
                {room.label}
              </option>
            ))}
          </select>
          <Button
            type="button"
            onClick={() => close("room")}
            disabled={!canSettle || !reservationId}
            className="w-full"
          >
            {closing === "room" ? <Spinner /> : null}
            {s.settleRoom}
          </Button>
          {!reservationId ? <p className="text-xs text-muted-foreground">{s.needRoomForSettle}</p> : null}
          <div className="grid grid-cols-2 gap-2">
            <Button type="button" variant="secondary" onClick={() => close("cash")} disabled={!canSettle} className="w-full">
              {closing === "cash" ? <Spinner /> : null}
              {s.settleCash}
            </Button>
            <Button type="button" variant="secondary" onClick={() => close("card")} disabled={!canSettle} className="w-full">
              {closing === "card" ? <Spinner /> : null}
              {s.settleCard}
            </Button>
          </div>
          <Button type="button" variant="ghost" onClick={() => close("void")} disabled={Boolean(closing)} className="w-full">
            {closing === "void" ? <Spinner /> : null}
            {s.voidCheck}
          </Button>
        </div>
      </div>
    </div>
  );
}

function ProductTapGrid({
  products,
  currency,
  onTap,
  strings: s,
}: {
  products: PanelProduct[];
  currency: string;
  onTap: (product: PanelProduct) => void;
  strings: PosStrings;
}) {
  const [query, setQuery] = useState("");
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return products.slice(0, 12);
    return products.filter((p) => `${p.code ?? ""} ${p.name ?? ""}`.toLowerCase().includes(q)).slice(0, 12);
  }, [products, query]);

  if (products.length === 0) {
    return <p className="text-sm text-muted-foreground">{s.noProductsFound}</p>;
  }

  return (
    <div className="grid gap-2">
      <input
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder={s.searchProduct}
        aria-label={s.searchProduct}
        className="h-10 rounded-xl border px-3 text-sm"
      />
      <div className="grid gap-1.5 sm:grid-cols-2 xl:grid-cols-3">
        {filtered.length === 0 ? (
          <p className="col-span-full p-2 text-sm text-muted-foreground">{s.noProductsFound}</p>
        ) : (
          filtered.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => onTap(p)}
              className="flex min-h-14 flex-col justify-center gap-0.5 rounded-xl border px-3 py-2 text-left text-sm transition hover:border-blue-400 hover:bg-blue-50 active:scale-[0.98] active:bg-blue-100"
            >
              <span className="truncate font-medium">{[p.code, p.name].filter(Boolean).join(" · ")}</span>
              <span className="text-xs text-muted-foreground tabular-nums">{formatMoneyCents(p.price_gross_cents, currency)}</span>
            </button>
          ))
        )}
      </div>
    </div>
  );
}

function ManualItemForm({
  strings: s,
  onAdd,
}: {
  strings: PosStrings;
  onAdd: (input: { description: string; quantity: string; unit_price: string; tax_rate_percent: string }) => void;
}) {
  const [description, setDescription] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [unitPrice, setUnitPrice] = useState("");
  const [taxRate, setTaxRate] = useState("0");

  return (
    <details className="group text-sm">
      <summary className="flex w-fit cursor-pointer items-center gap-1 rounded-lg px-2 py-1.5 font-medium text-blue-700 hover:bg-blue-50">
        <span className="text-base leading-none group-open:hidden">+</span>
        {s.manualItem}
      </summary>
      <form
        className="mt-2 grid gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (!description.trim() || displayToCents(unitPrice) == null) return;
          onAdd({ description: description.trim(), quantity, unit_price: unitPrice, tax_rate_percent: taxRate });
          setDescription("");
          setQuantity("1");
          setUnitPrice("");
        }}
      >
        <input
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          required
          placeholder={s.description}
          aria-label={s.description}
          className="h-10 rounded-xl border px-3 text-sm"
        />
        <div className="grid grid-cols-3 gap-2">
          <input
            value={quantity}
            onChange={(e) => setQuantity(e.target.value)}
            type="number"
            step="0.01"
            min="0.01"
            aria-label={s.quantity}
            className="h-10 rounded-xl border px-3 text-sm"
          />
          <input
            value={unitPrice}
            onChange={(e) => setUnitPrice(e.target.value)}
            required
            placeholder={s.unitPrice}
            aria-label={s.unitPrice}
            className="h-10 rounded-xl border px-3 text-sm"
          />
          <input
            value={taxRate}
            onChange={(e) => setTaxRate(e.target.value)}
            type="number"
            step="0.01"
            aria-label={s.taxRate}
            className="h-10 rounded-xl border px-3 text-sm"
          />
        </div>
        <Button type="submit" size="sm" variant="secondary" className="w-fit">
          {s.add}
        </Button>
      </form>
    </details>
  );
}

function TotalsRow({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={`flex items-center justify-between ${strong ? "text-base font-semibold" : "text-muted-foreground"}`}>
      <span>{label}</span>
      <span className="tabular-nums">{value}</span>
    </div>
  );
}

function normalizeItems(items: PosQuickItem[]): PosQuickItem[] {
  return items
    .map((it) => ({
      ...it,
      quantity: Number(it.quantity),
      unit_price_gross_cents: Number(it.unit_price_gross_cents),
      tax_rate_percent: Number(it.tax_rate_percent ?? 0),
      line_gross_cents: it.line_gross_cents == null ? null : Number(it.line_gross_cents),
    }))
    .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
}

function displayToCents(value: string): number | null {
  if (value.trim() === "") return null;
  const normalized = value.replace(/[^\d,.-]/g, "").replace(/\.(?=\d{3}(\D|$))/g, "").replace(",", ".");
  const parsed = Number.parseFloat(normalized);
  return Number.isFinite(parsed) ? Math.round(parsed * 100) : null;
}
