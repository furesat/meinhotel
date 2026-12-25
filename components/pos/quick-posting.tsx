"use client";

import { useMemo, useRef, useState } from "react";
import { HotelDate } from "@/components/i18n/hotel-date";
import { formatMoneyCents } from "@/lib/invoices/money";
import { ProductSearchPicker, type PickerProduct } from "@/components/pos/product-search-picker";
import { matchesReservationQuery, taxPortionCents } from "@/lib/pos/quick-posting";
import { displayToCents } from "@/lib/validations/folio";
import { quickPostManual, quickPostProduct, type QuickPostingResult } from "@/server/actions/quick-posting";
import type { QuickPostingStrings } from "@/lib/quick-posting-i18n";

export type QuickPostingReservation = {
  id: string;
  roomNumber: string | null;
  guestName: string;
  firstName: string | null;
  lastName: string | null;
  companyName: string | null;
  checkIn: string | null;
  checkOut: string | null;
  balanceCents: number | null;
  folioLocked: boolean;
};

export type QuickPostingProductOption = PickerProduct & {
  tax_rate_percent: number;
  department_label: string | null;
  revenue_code_label: string | null;
};

export type QuickPostingRevenueOption = {
  id: string;
  code: string | null;
  name: string | null;
  tax_rate_percent: number;
  department_label: string | null;
};

type Mode = "product" | "manual";

type Receipt = {
  roomNumber: string | null;
  guestName: string;
  amountCents: number;
  description: string;
  folioEntryId: string;
  idempotentReplay: boolean;
};

export function QuickPosting({
  currency,
  locale,
  canManual,
  reservations,
  products,
  revenueCodes,
  strings,
}: {
  currency: string;
  locale: string;
  canManual: boolean;
  reservations: QuickPostingReservation[];
  products: QuickPostingProductOption[];
  revenueCodes: QuickPostingRevenueOption[];
  strings: QuickPostingStrings;
}) {
  const s = strings;
  const money = (cents: number) => formatMoneyCents(cents, currency, locale);

  const [reservationId, setReservationId] = useState("");
  const [query, setQuery] = useState("");
  const [mode, setMode] = useState<Mode>("product");
  const [productId, setProductId] = useState("");
  const [quantity, setQuantity] = useState(1);
  const [revenueCodeId, setRevenueCodeId] = useState("");
  const [amount, setAmount] = useState("");
  const [description, setDescription] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<Receipt | null>(null);

  // Stable per-attempt idempotency token: minted on the first submit, reused on
  // a network retry, cleared on success or whenever the posting is edited (a
  // genuinely new posting must never reuse a key).
  const idemToken = useRef<string | null>(null);
  const resetToken = () => {
    idemToken.current = null;
  };

  const reservation = useMemo(() => reservations.find((r) => r.id === reservationId) ?? null, [reservations, reservationId]);
  const selectedProduct = useMemo(() => products.find((p) => p.id === productId) ?? null, [products, productId]);
  const selectedRevenue = useMemo(() => revenueCodes.find((r) => r.id === revenueCodeId) ?? null, [revenueCodes, revenueCodeId]);

  const filteredReservations = useMemo(
    () => reservations.filter((r) => matchesReservationQuery(r, query)),
    [reservations, query],
  );

  // ── Accounting preview (display only; the server re-resolves everything) ────
  const manualAmountCents = mode === "manual" ? displayToCents(amount) ?? 0 : 0;
  const grossCents =
    mode === "product"
      ? Math.round((selectedProduct?.price_gross_cents ?? 0) * (Number.isFinite(quantity) ? quantity : 0))
      : manualAmountCents;
  const taxRate = mode === "product" ? Number(selectedProduct?.tax_rate_percent ?? 0) : Number(selectedRevenue?.tax_rate_percent ?? 0);
  const departmentLabel = mode === "product" ? selectedProduct?.department_label ?? null : selectedRevenue?.department_label ?? null;
  const revenueLabel = mode === "product" ? selectedProduct?.revenue_code_label ?? null : label(selectedRevenue);
  const taxCents = taxPortionCents(grossCents, taxRate);

  const postable = !!reservation && !reservation.folioLocked;
  const canSubmit =
    postable &&
    !pending &&
    (mode === "product" ? !!productId && Number(quantity) > 0 : !!revenueCodeId && manualAmountCents > 0 && description.trim().length > 0);

  function pickReservation(id: string) {
    setReservationId(id);
    setError(null);
    resetToken();
  }

  function selectMode(next: Mode) {
    if (next === "manual" && !canManual) return;
    setMode(next);
    setError(null);
    resetToken();
  }

  async function submit() {
    if (pending) return; // hard guard against a double-tap racing the state update
    if (!reservation) {
      setError(s.selectReservationFirst);
      return;
    }
    if (mode === "product" && !productId) {
      setError(s.selectProductFirst);
      return;
    }
    if (mode === "manual") {
      if (!revenueCodeId) {
        setError(s.selectRevenueFirst);
        return;
      }
      if (manualAmountCents <= 0) {
        setError(s.enterAmount);
        return;
      }
    }
    setPending(true);
    setError(null);
    const key = (idemToken.current ??= crypto.randomUUID());
    try {
      const result: QuickPostingResult =
        mode === "product"
          ? await quickPostProduct({
              reservation_id: reservation.id,
              product_id: productId,
              quantity,
              idempotency_key: key,
            })
          : await quickPostManual({
              reservation_id: reservation.id,
              revenue_code_id: revenueCodeId,
              amount,
              description: description.trim(),
              idempotency_key: key,
            });

      if (!result.ok) {
        // Keep the token so a retry of the SAME request de-duplicates. The typed
        // code is resolved to the viewer's language here (never a raw DB string).
        setError(s.errors[result.code] ?? s.errors.failed);
        return;
      }
      // Success: show the receipt, keep the reservation, clear the entry fields
      // and retire the idempotency token so the next posting gets a fresh key.
      setReceipt({
        roomNumber: reservation.roomNumber,
        guestName: reservation.guestName,
        amountCents: result.amountCents,
        description: result.description,
        folioEntryId: result.folioEntryId,
        idempotentReplay: result.idempotentReplay,
      });
      setProductId("");
      setQuantity(1);
      setRevenueCodeId("");
      setAmount("");
      setDescription("");
      resetToken();
    } catch {
      // Network/unknown failure: keep the token so the retry replays.
      setError(s.errors.failed);
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
      <div className="space-y-4">
        {/* Reservation selection */}
        <section className="rounded-2xl border bg-card p-4">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-sm font-semibold">{s.reservation}</h2>
            {reservation ? (
              <button type="button" onClick={() => pickReservation("")} className="text-xs text-blue-700 hover:underline">
                {s.change}
              </button>
            ) : null}
          </div>

          {reservation ? (
            <SelectedReservation reservation={reservation} money={money} s={s} />
          ) : reservations.length === 0 ? (
            <p className="text-sm text-muted-foreground">{s.noEligible}</p>
          ) : (
            <div className="space-y-2">
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={s.reservationSearch}
                aria-label={s.reservationSearch}
                autoFocus
                className="h-11 w-full rounded-xl border px-3 text-sm"
              />
              <div className="grid max-h-72 gap-1 overflow-y-auto rounded-xl border p-1">
                {filteredReservations.length === 0 ? (
                  <p className="p-2 text-xs text-muted-foreground">{s.noSearchResult}</p>
                ) : (
                  filteredReservations.map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      disabled={r.folioLocked}
                      onClick={() => pickReservation(r.id)}
                      title={r.folioLocked ? s.lockedHint : undefined}
                      className={`flex items-center justify-between gap-3 rounded-lg border px-3 py-2 text-left text-sm ${
                        r.folioLocked ? "cursor-not-allowed opacity-60" : "hover:border-blue-400 hover:bg-blue-50"
                      }`}
                    >
                      <span className="min-w-0">
                        <span className="flex items-center gap-2 font-medium">
                          {r.roomNumber ? <span className="tabular-nums">{r.roomNumber}</span> : null}
                          <span className="truncate">{r.guestName}</span>
                          {r.folioLocked ? <LockBadge label={s.locked} /> : null}
                        </span>
                        <span className="block truncate text-xs text-muted-foreground">
                          <HotelDate value={r.checkIn} to={r.checkOut} empty="" />
                        </span>
                      </span>
                      {r.balanceCents != null ? (
                        <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{money(r.balanceCents)}</span>
                      ) : null}
                    </button>
                  ))
                )}
              </div>
            </div>
          )}
        </section>

        {/* Posting type + entry */}
        <section className="rounded-2xl border bg-card p-4">
          <div className="mb-3">
            <h2 className="mb-2 text-sm font-semibold">{s.postingType}</h2>
            <div className="inline-flex rounded-xl border bg-slate-50 p-1 text-sm">
              <TabButton active={mode === "product"} onClick={() => selectMode("product")}>
                {s.productMode}
              </TabButton>
              <TabButton active={mode === "manual"} disabled={!canManual} onClick={() => selectMode("manual")}>
                {s.manualMode}
              </TabButton>
            </div>
            {!canManual ? <p className="mt-2 text-xs text-muted-foreground">{s.manualRestricted}</p> : null}
          </div>

          {mode === "product" ? (
            <div className="space-y-2">
              <label className="block text-xs font-medium text-muted-foreground">{s.product}</label>
              {products.length === 0 ? (
                <p className="text-sm text-muted-foreground">{s.noProducts}</p>
              ) : (
                <ProductSearchPicker
                  products={products}
                  currency={currency}
                  productId={productId}
                  quantity={quantity}
                  onProductChange={(id) => {
                    setProductId(id);
                    resetToken();
                  }}
                  onQuantityChange={(q) => {
                    setQuantity(q);
                    resetToken();
                  }}
                  searchPlaceholder={s.productSearch}
                  emptyLabel={s.noProducts}
                  changeProductLabel={s.change}
                />
              )}
            </div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block text-sm">
                <span className="mb-1 block text-xs font-medium text-muted-foreground">{s.revenueCode}</span>
                <select
                  value={revenueCodeId}
                  onChange={(e) => {
                    setRevenueCodeId(e.target.value);
                    resetToken();
                  }}
                  className="h-11 w-full rounded-xl border bg-white px-3 text-sm"
                >
                  <option value="">{s.selectRevenueCode}</option>
                  {revenueCodes.map((r) => (
                    <option key={r.id} value={r.id}>
                      {label(r)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-sm">
                <span className="mb-1 block text-xs font-medium text-muted-foreground">{s.amount}</span>
                <input
                  inputMode="decimal"
                  value={amount}
                  onChange={(e) => {
                    setAmount(e.target.value);
                    resetToken();
                  }}
                  placeholder="0,00"
                  aria-label={s.amount}
                  className="h-11 w-full rounded-xl border px-3 text-sm tabular-nums"
                />
              </label>
              <div className="flex items-center gap-2 sm:col-span-2">
                <span className="text-xs text-muted-foreground">{s.quantity}: 1</span>
              </div>
              {/* Manual mode requires a description; product mode has none
                  (create_product_folio_charge stores the canonical product name). */}
              <label className="block text-sm sm:col-span-2">
                <span className="mb-1 block text-xs font-medium text-muted-foreground">{s.descriptionRequired}</span>
                <input
                  value={description}
                  onChange={(e) => {
                    setDescription(e.target.value);
                    resetToken();
                  }}
                  maxLength={300}
                  placeholder={s.description}
                  aria-label={s.descriptionRequired}
                  className="h-11 w-full rounded-xl border px-3 text-sm"
                />
              </label>
            </div>
          )}
        </section>
      </div>

      {/* Right column: accounting preview + submit + receipt */}
      <aside className="space-y-4">
        <section className="rounded-2xl border bg-card p-4">
          <h2 className="mb-3 text-sm font-semibold">{s.accounting}</h2>
          <dl className="space-y-2 text-sm">
            <PreviewRow label={s.department} value={departmentLabel ?? s.autoResolved} muted={!departmentLabel} />
            <PreviewRow label={s.revenueCode} value={revenueLabel ?? s.autoResolved} muted={!revenueLabel} />
            <PreviewRow label={s.taxRate} value={taxRate > 0 ? `${taxRate}% · ${money(taxCents)}` : "—"} muted={taxRate <= 0} />
            <div className="mt-2 flex items-center justify-between border-t pt-3">
              <dt className="font-semibold">{s.total}</dt>
              <dd className="text-lg font-semibold tabular-nums">{money(grossCents)}</dd>
            </div>
          </dl>
          <button
            type="button"
            onClick={submit}
            disabled={!canSubmit}
            className="mt-4 flex h-12 w-full items-center justify-center rounded-xl bg-blue-600 text-sm font-semibold text-white transition enabled:hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {pending ? s.posting : s.post}
          </button>
          {reservation?.folioLocked ? <p className="mt-2 text-xs text-amber-700">{s.lockedHint}</p> : null}
          {error ? <p className="mt-2 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p> : null}
        </section>

        {receipt ? (
          <section className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4">
            <div className="mb-2 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-emerald-900">✓ {s.receiptTitle}</h2>
              <button
                type="button"
                onClick={() => setReceipt(null)}
                className="text-xs text-emerald-800 hover:underline"
              >
                {s.postedAnother}
              </button>
            </div>
            <dl className="space-y-1 text-sm text-emerald-900">
              <ReceiptRow label={s.receiptRoom} value={receipt.roomNumber ?? "—"} />
              <ReceiptRow label={s.receiptGuest} value={receipt.guestName} />
              <ReceiptRow label={s.receiptAmount} value={money(receipt.amountCents)} strong />
              <ReceiptRow label={s.receiptDescription} value={receipt.description} />
              <ReceiptRow label={s.receiptRef} value={receipt.folioEntryId} mono />
            </dl>
            {receipt.idempotentReplay ? <p className="mt-2 text-xs text-emerald-800">{s.replayNote}</p> : null}
          </section>
        ) : null}
      </aside>
    </div>
  );
}

function label(row: { code?: string | null; name?: string | null } | null): string | null {
  if (!row) return null;
  return [row.code, row.name].filter(Boolean).join(" · ") || row.name || null;
}

function SelectedReservation({
  reservation,
  money,
  s,
}: {
  reservation: QuickPostingReservation;
  money: (cents: number) => string;
  s: QuickPostingStrings;
}) {
  return (
    <div className="rounded-xl border border-blue-200 bg-blue-50 p-3">
      <div className="flex items-center gap-2">
        {reservation.roomNumber ? (
          <span className="rounded-lg bg-blue-600 px-2 py-1 text-sm font-semibold tabular-nums text-white">
            {reservation.roomNumber}
          </span>
        ) : null}
        <span className="font-semibold">{reservation.guestName}</span>
        {reservation.folioLocked ? <LockBadge label={s.locked} /> : null}
      </div>
      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
        {reservation.checkIn || reservation.checkOut ? (
          <span>
            {s.checkInOut}: <HotelDate value={reservation.checkIn} to={reservation.checkOut} empty="" />
          </span>
        ) : null}
        {reservation.balanceCents != null ? (
          <span>
            {s.balance}: <span className="font-medium tabular-nums text-foreground">{money(reservation.balanceCents)}</span>
          </span>
        ) : null}
      </div>
    </div>
  );
}

function TabButton({
  active,
  disabled,
  onClick,
  children,
}: {
  active: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`rounded-lg px-4 py-1.5 font-medium transition ${
        active ? "bg-white text-blue-700 shadow-sm" : "text-muted-foreground"
      } ${disabled ? "cursor-not-allowed opacity-50" : ""}`}
    >
      {children}
    </button>
  );
}

function LockBadge({ label }: { label: string }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-md bg-amber-100 px-1.5 py-0.5 text-[11px] font-medium text-amber-800">
      🔒 {label}
    </span>
  );
}

function PreviewRow({ label, value, muted }: { label: string; value: string; muted?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className={`min-w-0 truncate text-right ${muted ? "text-muted-foreground" : "font-medium"}`}>{value}</dd>
    </div>
  );
}

function ReceiptRow({ label, value, strong, mono }: { label: string; value: string; strong?: boolean; mono?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <dt className="text-emerald-800">{label}</dt>
      <dd className={`min-w-0 truncate text-right ${strong ? "text-base font-semibold" : ""} ${mono ? "font-mono text-xs" : ""}`}>
        {value}
      </dd>
    </div>
  );
}
