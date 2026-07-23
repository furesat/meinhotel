"use client";

// Root client component of the Bar POS terminal. Owns the cart, the section
// router, the topbar quick actions and every server mutation (open check, add
// items, settle, void, move). Screens receive a single controller object.

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { getBarPosStrings, type BarPosStrings } from "@/lib/pos/bar-i18n";
import { posThemeStyle, type PosThemeConfig } from "@/lib/pos/theme";
import { netFromGross } from "@/lib/invoices/money";
import type {
  BarPosBootstrap,
  BarPosFloorLayout,
  BarPosOpenCheck,
  BarPosProduct,
} from "@/lib/pos/bar-types";
import {
  addPosProductItems,
  quickAddPosItemFromProduct,
  quickAddPosItemManual,
  quickMovePosCheck,
  quickOpenPosCheck,
  quickSettlePosCheck,
  quickSyncBarMenu,
  quickVoidPosCheck,
  quickUpdatePosTheme,
  quickUpdatePosTableLayout,
  savePosBasket,
} from "@/server/actions/pos";
import { basketMessage } from "@/lib/pos/atomic-basket";
import type { SavePosBasketLine } from "@/lib/validations/pos";
import { PosShell, type BarPosSection } from "@/components/pos/bar/pos-shell";
import { PosButton, PosToast, posMoney } from "@/components/pos/bar/primitives";
import { PosIcon } from "@/components/pos/bar/icons";
import { OrderScreen } from "@/components/pos/bar/order-screen";
import { ProductDetailScreen } from "@/components/pos/bar/product-detail-screen";
import { TablesScreen } from "@/components/pos/bar/tables-screen";
import { RoomChargeScreen } from "@/components/pos/bar/room-charge-screen";
import { PaymentsScreen } from "@/components/pos/bar/payments-screen";
import { ReportsScreen } from "@/components/pos/bar/reports-screen";
import { StockScreen } from "@/components/pos/bar/stock-screen";
import { SettingsScreen } from "@/components/pos/bar/settings-screen";
import { ReservationsScreen } from "@/components/pos/bar/reservations-screen";
import { ReceiptModal } from "@/components/pos/bar/receipt-preview";
import { ManualLineModal } from "@/components/pos/bar/manual-line-modal";

export type CartLine = {
  key: string;
  product: BarPosProduct;
  quantity: number;
  note: string;
  modifierLabels: string[];
  unitPriceCents: number;
  /** Set for an ARBITRARY manual line (not a catalog product): the chosen
   *  active folio-postable revenue code that routes its tax/department. */
  manual?: { revenueCodeId: string };
};

export type CartTotals = {
  itemsGrossCents: number;
  serviceCents: number;
  discountCents: number;
  vatCents: number;
  totalCents: number;
  dominantRate: number | null;
};

export function centsToInput(cents: number): string {
  return (cents / 100).toFixed(2);
}

export function computeCartTotals(cart: CartLine[], serviceRatePercent: number, discountPercent: number): CartTotals {
  let itemsGrossCents = 0;
  let vatCents = 0;
  const rateGross = new Map<number, number>();
  for (const line of cart) {
    const gross = Math.round(line.unitPriceCents * line.quantity);
    itemsGrossCents += gross;
    vatCents += gross - netFromGross(gross, line.product.taxRatePercent);
    rateGross.set(line.product.taxRatePercent, (rateGross.get(line.product.taxRatePercent) ?? 0) + gross);
  }
  let dominantRate: number | null = null;
  let max = -1;
  for (const [rate, gross] of rateGross) if (gross > max) [dominantRate, max] = [rate, gross];
  const serviceCents = Math.round((itemsGrossCents * serviceRatePercent) / 100);
  const discountCents = Math.round((itemsGrossCents * discountPercent) / 100);
  const adjust = serviceCents - discountCents;
  if (adjust !== 0 && dominantRate != null) vatCents += adjust - netFromGross(adjust, dominantRate);
  return { itemsGrossCents, serviceCents, discountCents, vatCents, totalCents: itemsGrossCents + serviceCents - discountCents, dominantRate };
}

export function checkTotalsOf(check: BarPosOpenCheck): { grossCents: number; vatCents: number; itemCount: number } {
  let grossCents = 0;
  let vatCents = 0;
  for (const it of check.items) {
    grossCents += it.lineGrossCents;
    vatCents += it.lineGrossCents - netFromGross(it.lineGrossCents, it.taxRatePercent);
  }
  return { grossCents, vatCents, itemCount: check.items.length };
}

export type BarPosController = {
  data: BarPosBootstrap;
  s: BarPosStrings;
  money: (cents: number) => string;
  formatTime: (iso: string) => string;
  formatDate: (iso: string) => string;
  // cart / order
  cart: CartLine[];
  cartTableName: string | null;
  setCartTableName: (name: string | null) => void;
  addToCart: (product: BarPosProduct, opts?: { quantity?: number; note?: string; modifierLabels?: string[]; unitPriceCents?: number }) => void;
  updateQuantity: (key: string, quantity: number) => void;
  removeLine: (key: string) => void;
  clearCart: () => void;
  cartTotals: CartTotals;
  orderNote: string;
  serviceRatePercent: number;
  setServiceRatePercent: (value: number) => void;
  discountPercent: number;
  setDiscountPercent: (value: number) => void;
  sendOrder: () => Promise<void>;
  sendOrderToRoom: () => Promise<void>;
  // product detail
  detailProduct: BarPosProduct | null;
  openProductDetail: (product: BarPosProduct) => void;
  closeProductDetail: () => void;
  // tables / checks
  checks: BarPosOpenCheck[];
  checkForTable: (tableName: string) => BarPosOpenCheck | undefined;
  selectedTableId: string | null;
  setSelectedTableId: (id: string | null) => void;
  billRequested: ReadonlySet<string>;
  requestBill: (tableName: string) => void;
  moveCheck: (checkId: string, newLabel: string) => Promise<void>;
  // payments
  payCheckId: string | null;
  setPayCheckId: (id: string | null) => void;
  settleCheck: (
    checkId: string,
    method: "cash" | "card" | "room",
    opts?: { reservationId?: string | null; serviceCents?: number; discountCents?: number; serviceLabel?: string; discountLabel?: string; dominantRate?: number | null },
  ) => Promise<boolean>;
  voidCheck: (checkId: string) => Promise<boolean>;
  // room charge
  selectedReservationId: string | null;
  setSelectedReservationId: (id: string | null) => void;
  // catalog
  syncMenu: () => Promise<void>;
  /** product icon for a stored check-item description (name/code matching) */
  iconFor: (description: string) => string;
  // ui
  busy: boolean;
  toastOk: (text: string) => void;
  toastErr: (text: string) => void;
  goto: (section: BarPosSection) => void;
  searchQuery: string;
  savePosTheme: (theme: PosThemeConfig) => Promise<boolean>;
  saveTableLayout: (layout: BarPosFloorLayout) => Promise<boolean>;
  openReceipt: (payload: { title: string; lines: { description: string; quantity: number; totalCents: number }[]; totals: CartTotals; tipCents?: number }) => void;
};

let keySeq = 0;

export function BarPosApp({ data }: { data: BarPosBootstrap }) {
  const router = useRouter();
  const s = useMemo(() => getBarPosStrings(data.language), [data.language]);
  const money = (cents: number) => posMoney(cents, data.hotel.currency, data.language);
  const locale = data.language === "tr" ? "tr-TR" : data.language === "en" ? "en-GB" : "de-DE";
  const formatTime = (iso: string) =>
    new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit", timeZone: data.hotel.timezone }).format(new Date(iso));
  const formatDate = (iso: string) =>
    new Intl.DateTimeFormat(locale, { day: "2-digit", month: "2-digit", year: "numeric", timeZone: data.hotel.timezone }).format(new Date(iso));

  const [section, setSection] = useState<BarPosSection>("order");
  const [searchQuery, setSearchQuery] = useState("");
  const [cart, setCart] = useState<CartLine[]>([]);
  const [cartTableName, setCartTableName] = useState<string | null>(null);
  const [orderNote, setOrderNote] = useState("");
  const [serviceRatePercent, setServiceRatePercent] = useState(10);
  const [discountPercent, setDiscountPercent] = useState(0);
  const [detailProduct, setDetailProduct] = useState<BarPosProduct | null>(null);
  const [checks, setChecks] = useState(data.openChecks);
  const [selectedTableId, setSelectedTableId] = useState<string | null>(null);
  const [billRequested, setBillRequested] = useState<ReadonlySet<string>>(new Set());
  const [payCheckId, setPayCheckId] = useState<string | null>(null);
  const [selectedReservationId, setSelectedReservationId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [notePopover, setNotePopover] = useState(false);
  const [discountPopover, setDiscountPopover] = useState(false);
  const [morePopover, setMorePopover] = useState(false);
  const [manualOpen, setManualOpen] = useState(false);
  const [receipt, setReceipt] = useState<Parameters<BarPosController["openReceipt"]>[0] | null>(null);
  const [posTheme, setPosTheme] = useState(data.posTheme);
  const [tables, setTables] = useState(data.tables);
  const [tableLayout, setTableLayout] = useState(data.tableLayout);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // One stable idempotency key per deliberate order save. Reused on a network
  // retry, cleared on authoritative success (clearCart) OR any basket edit — a
  // changed batch must never reuse a key.
  const atomicKeyRef = useRef<string | null>(null);
  const resetAtomicKey = () => {
    atomicKeyRef.current = null;
  };

  useEffect(() => setChecks(data.openChecks), [data.openChecks]);
  useEffect(() => { setTables(data.tables); setTableLayout(data.tableLayout); }, [data.tables, data.tableLayout]);
  useEffect(() => () => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
  }, []);

  function showToast(kind: "ok" | "err", text: string) {
    if (toastTimer.current) clearTimeout(toastTimer.current);
    setToast({ kind, text });
    toastTimer.current = setTimeout(() => setToast(null), 3200);
  }
  const toastOk = (text: string) => showToast("ok", text);
  const toastErr = (text: string) => showToast("err", text);

  const cartTotals = useMemo(() => computeCartTotals(cart, serviceRatePercent, discountPercent), [cart, serviceRatePercent, discountPercent]);


  async function savePosTheme(theme: PosThemeConfig): Promise<boolean> {
    if (!data.staff.canManagePosTheme) {
      toastErr(s.settings.theme.permissionDenied);
      return false;
    }
    setBusy(true);
    const previous = posTheme;
    setPosTheme(theme);
    try {
      const result = await quickUpdatePosTheme({ preset: theme.preset, customAccent: theme.customAccent });
      if (!result.ok) {
        setPosTheme(previous);
        toastErr(result.error || s.errors.generic);
        return false;
      }
      setPosTheme(result.posTheme as PosThemeConfig);
      toastOk(s.settings.theme.saved);
      router.refresh();
      return true;
    } catch {
      setPosTheme(previous);
      toastErr(s.errors.generic);
      return false;
    } finally {
      setBusy(false);
    }
  }


  async function saveTableLayout(layout: BarPosFloorLayout): Promise<boolean> {
    if (!data.staff.canManagePosTheme) {
      toastErr(s.settings.theme.permissionDenied);
      return false;
    }
    setBusy(true);
    const previousTables = tables;
    const previousLayout = tableLayout;
    setTables(layout.tables);
    setTableLayout(layout);
    try {
      const result = await quickUpdatePosTableLayout(layout);
      if (!result.ok) {
        setTables(previousTables);
        setTableLayout(previousLayout);
        toastErr(result.error || s.errors.generic);
        return false;
      }
      setTables(result.tableLayout.tables);
      setTableLayout(result.tableLayout);
      toastOk(s.tables.layoutSaved);
      router.refresh();
      return true;
    } catch {
      setTables(previousTables);
      setTableLayout(previousLayout);
      toastErr(s.errors.generic);
      return false;
    } finally {
      setBusy(false);
    }
  }

  function addToCart(product: BarPosProduct, opts?: { quantity?: number; note?: string; modifierLabels?: string[]; unitPriceCents?: number }) {
    resetAtomicKey();
    const note = opts?.note?.trim() ?? "";
    const modifierLabels = opts?.modifierLabels ?? [];
    const unitPriceCents = opts?.unitPriceCents ?? product.priceCents;
    setCart((current) => {
      const mergeable = current.find(
        (line) =>
          line.product.id === product.id &&
          line.note === note &&
          line.unitPriceCents === unitPriceCents &&
          line.modifierLabels.join("|") === modifierLabels.join("|"),
      );
      if (mergeable) {
        return current.map((line) => (line === mergeable ? { ...line, quantity: line.quantity + (opts?.quantity ?? 1) } : line));
      }
      return [...current, { key: `line-${++keySeq}`, product, quantity: opts?.quantity ?? 1, note, modifierLabels, unitPriceCents }];
    });
  }

  function updateQuantity(key: string, quantity: number) {
    resetAtomicKey();
    setCart((current) =>
      quantity <= 0 ? current.filter((line) => line.key !== key) : current.map((line) => (line.key === key ? { ...line, quantity } : line)),
    );
  }

  const removeLine = (key: string) => {
    resetAtomicKey();
    setCart((current) => current.filter((line) => line.key !== key));
  };
  const clearCart = () => {
    resetAtomicKey();
    setCart([]);
    setOrderNote("");
    setDiscountPercent(0);
  };

  const checkForTable = (tableName: string) => checks.find((check) => check.tableLabel === tableName);

  // Arbitrary manual product (owner/manager only): stored as a synthetic cart
  // line carrying the chosen revenue code. It is NOT a catalog product, so the
  // basket sends it as a `manual` line and the server derives tax/department from
  // the revenue code. The synthetic product's name IS the line description.
  function addManualLine(input: { description: string; unitPriceCents: number; quantity: number; revenueCodeId: string; note: string }) {
    if (!data.staff.canPostManual) {
      toastErr(s.errors.generic);
      return;
    }
    resetAtomicKey();
    const product: BarPosProduct = {
      id: `manual-${++keySeq}`,
      demo: false,
      code: null,
      name: input.description,
      category: "snack",
      priceCents: input.unitPriceCents,
      taxRatePercent: 0,
      icon: "receipt",
      description: null,
      prepMinutes: null,
      portion: null,
      ingredients: null,
      allergens: null,
      pairing: null,
      popular: false,
    };
    setCart((current) => [
      ...current,
      { key: `line-${++keySeq}`, product, quantity: input.quantity, note: input.note, modifierLabels: [], unitPriceCents: input.unitPriceCents, manual: { revenueCodeId: input.revenueCodeId } },
    ]);
    setManualOpen(false);
    toastOk(s.manual.add);
  }

  // Basket line classification for the atomic save.
  //  • MANUAL  — an arbitrary (non-catalog) product entered via the owner/manager
  //    dialog; it carries the chosen revenue code that routes its accounting.
  //  • DEMO    — a sample/placeholder catalog item (not a real DB product); it
  //    cannot post to a real folio and is BLOCKED (never a silent tax-free line).
  //  • OVERRIDE— a real catalog product whose price was changed (modifiers or a
  //    manual price tweak); routed as catalog_override so product identity and
  //    tax/department stay server-derived and only the unit price is overridden.
  //  • CATALOG — a real product at its own price.
  const isManualLine = (line: CartLine): boolean => line.manual != null;
  const isDemoLine = (line: CartLine): boolean => !isManualLine(line) && line.product.demo;
  const isCatalogOverride = (line: CartLine): boolean =>
    !isManualLine(line) && !line.product.demo && line.unitPriceCents !== line.product.priceCents;
  const isPlainCatalog = (line: CartLine): boolean =>
    !isManualLine(line) && !line.product.demo && line.unitPriceCents === line.product.priceCents;
  // Text-only modifiers + kitchen note become a real ITEM NOTE (stored in
  // pos_check_items.notes) — never a price change, never a separate line.
  const catalogNote = (line: CartLine): string =>
    [line.modifierLabels.join(", "), line.note].filter(Boolean).join(" · ").slice(0, 300);

  // Legacy per-line catalog add — the EXPLICIT non-capable path (chosen up-front
  // from capability flags, NOT an automatic mid-operation fallback). Preserves
  // the pending basket: returns the first line error without clearing the cart.
  async function pushCatalogLegacy(checkId: string, catalogLines: CartLine[]): Promise<string | null> {
    for (const line of catalogLines) {
      const result = await quickAddPosItemFromProduct({ check_id: checkId, product_id: line.product.id, quantity: line.quantity });
      if (!result.ok) return result.error;
    }
    return null;
  }

  async function pushCartLines(checkId: string, atomicKey?: string): Promise<string | null> {
    // Demo/sample products can never post to a real folio (no DB product, no
    // revenue routing) — block rather than silently create a tax-free line.
    if (cart.some(isDemoLine)) return basketMessage(data.language, "demo_not_postable");

    const plainCatalog = cart.filter(isPlainCatalog);
    const overrideLines = cart.filter(isCatalogOverride);
    const manualLines = cart.filter(isManualLine);
    const orderNoteText = orderNote.trim();

    // COMPLETE-BASKET path: ONE transaction for the WHOLE basket (catalog +
    // catalog_override + manual + item notes + order-level note), all-or-nothing.
    // There is NO automatic legacy fallback — if the RPC did not execute
    // (capability reported ready but missing/stale) the error surfaces unchanged
    // so we never double-post or silently drop override/manual lines/notes.
    if (data.atomicBasket && atomicKey) {
      const lines: SavePosBasketLine[] = [];
      for (const line of cart) {
        const note = catalogNote(line) || undefined;
        if (isManualLine(line)) {
          lines.push({ kind: "manual", description: line.product.name.slice(0, 300), quantity: line.quantity, unit_price_gross_cents: line.unitPriceCents, revenue_code_id: line.manual!.revenueCodeId, note });
        } else if (isCatalogOverride(line)) {
          lines.push({ kind: "catalog_override", product_id: line.product.id, quantity: line.quantity, unit_price_gross_cents: line.unitPriceCents, note });
        } else {
          lines.push({ kind: "catalog", product_id: line.product.id, quantity: line.quantity, note });
        }
      }
      if (orderNoteText) lines.push({ kind: "note", description: orderNoteText.slice(0, 500) });
      const result = await savePosBasket({ check_id: checkId, lines, idempotency_key: atomicKey });
      return result.ok ? null : result.error;
    }

    // Capability absent: a basket that needs the atomic path (override/manual
    // price, item notes, or an order-level note) is BLOCKED, not partially posted.
    const needsBasket =
      overrideLines.length > 0 || manualLines.length > 0 || orderNoteText !== "" || plainCatalog.some((line) => catalogNote(line) !== "");
    if (needsBasket) return basketMessage(data.language, "mixed_basket_requires_update");

    // Pure plain-catalog basket: the catalog-only atomic batch when applied,
    // otherwise the explicit legacy per-line path. No error-triggered fallback.
    if (data.atomicProductItems && atomicKey && plainCatalog.length > 0) {
      const result = await addPosProductItems({
        check_id: checkId,
        items: plainCatalog.map((line) => ({ product_id: line.product.id, quantity: line.quantity })),
        idempotency_key: atomicKey,
      });
      return result.ok ? null : result.error;
    }
    if (plainCatalog.length > 0) return pushCatalogLegacy(checkId, plainCatalog);
    return null;
  }

  async function resolveCheckId(target: { tableLabel: string | null; reservationId?: string | null }): Promise<{ checkId?: string; error?: string }> {
    if (target.tableLabel) {
      const existing = checkForTable(target.tableLabel);
      if (existing) return { checkId: existing.id };
    }
    const result = await quickOpenPosCheck({
      outlet_id: data.outletId,
      table_label: target.tableLabel,
      reservation_id: target.reservationId ?? null,
    });
    if (!result.ok) return { error: result.error };
    return { checkId: result.checkId };
  }

  async function sendOrder() {
    if (cart.length === 0 || busy) return;
    setBusy(true);
    try {
      const tableLabel = cartTableName ?? s.order.walkIn;
      const resolved = await resolveCheckId({ tableLabel });
      if (!resolved.checkId) {
        toastErr(resolved.error ?? s.errors.generic);
        return;
      }
      const atomicKey = (atomicKeyRef.current ??= crypto.randomUUID());
      const error = await pushCartLines(resolved.checkId, atomicKey);
      if (error) {
        // Keep the basket AND the idempotency key so a retry replays safely.
        toastErr(error);
        return;
      }
      clearCart();
      toastOk(s.order.sent);
      router.refresh();
    } catch {
      toastErr(s.errors.refresh);
    } finally {
      setBusy(false);
    }
  }

  async function sendOrderToRoom() {
    if (cart.length === 0 || busy) return;
    if (!selectedReservationId) {
      toastErr(s.order.pickRoomFirst);
      setSection("roomCharge");
      return;
    }
    setBusy(true);
    try {
      const resolved = await resolveCheckId({ tableLabel: cartTableName, reservationId: selectedReservationId });
      if (!resolved.checkId) {
        toastErr(resolved.error ?? s.errors.generic);
        return;
      }
      const atomicKey = (atomicKeyRef.current ??= crypto.randomUUID());
      const error = await pushCartLines(resolved.checkId, atomicKey);
      if (error) {
        toastErr(error);
        return;
      }
      const ok = await settleCheckInternal(resolved.checkId, "room", {
        reservationId: selectedReservationId,
        serviceCents: cartTotals.serviceCents,
        discountCents: cartTotals.discountCents,
        dominantRate: cartTotals.dominantRate,
      });
      if (ok) {
        clearCart();
        toastOk(s.roomCharge.transferred);
        router.refresh();
      }
    } catch {
      toastErr(s.errors.refresh);
    } finally {
      setBusy(false);
    }
  }

  async function settleCheckInternal(
    checkId: string,
    method: "cash" | "card" | "room",
    opts?: { reservationId?: string | null; serviceCents?: number; discountCents?: number; serviceLabel?: string; discountLabel?: string; dominantRate?: number | null },
  ): Promise<boolean> {
    const rate = String(opts?.dominantRate ?? 0);
    if (opts?.serviceCents) {
      const label = opts.serviceLabel ?? `${s.payments.serviceCharge} (%${serviceRatePercent})`;
      const added = await quickAddPosItemManual({
        check_id: checkId,
        description: label,
        quantity: "1",
        unit_price: centsToInput(opts.serviceCents),
        tax_rate_percent: rate,
      });
      if (!added.ok) {
        toastErr(added.error);
        return false;
      }
    }
    if (opts?.discountCents) {
      const label = opts.discountLabel ?? s.payments.discount;
      const added = await quickAddPosItemManual({
        check_id: checkId,
        description: label,
        quantity: "1",
        unit_price: centsToInput(-Math.abs(opts.discountCents)),
        tax_rate_percent: rate,
      });
      if (!added.ok) {
        toastErr(added.error);
        return false;
      }
    }
    const result = await quickSettlePosCheck({ check_id: checkId, method, reservation_id: opts?.reservationId ?? null });
    if (!result.ok) {
      toastErr(result.error);
      return false;
    }
    return true;
  }

  async function settleCheck(
    checkId: string,
    method: "cash" | "card" | "room",
    opts?: Parameters<BarPosController["settleCheck"]>[2],
  ): Promise<boolean> {
    if (busy) return false;
    setBusy(true);
    try {
      const ok = await settleCheckInternal(checkId, method, opts);
      if (ok) {
        if (payCheckId === checkId) setPayCheckId(null);
        router.refresh();
      }
      return ok;
    } catch {
      toastErr(s.errors.refresh);
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function voidCheck(checkId: string): Promise<boolean> {
    if (busy) return false;
    if (!window.confirm(s.payments.confirmVoid)) return false;
    setBusy(true);
    try {
      const result = await quickVoidPosCheck({ check_id: checkId });
      if (!result.ok) {
        toastErr(result.error);
        return false;
      }
      if (payCheckId === checkId) setPayCheckId(null);
      setChecks((current) => current.filter((check) => check.id !== checkId));
      toastOk(s.payments.voided);
      router.refresh();
      return true;
    } catch {
      toastErr(s.errors.refresh);
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function moveCheck(checkId: string, newLabel: string) {
    if (busy) return;
    setBusy(true);
    try {
      const result = await quickMovePosCheck({ check_id: checkId, table_label: newLabel });
      if (!result.ok) {
        toastErr(result.error);
        return;
      }
      setChecks((current) => current.map((check) => (check.id === checkId ? { ...check, tableLabel: newLabel } : check)));
      router.refresh();
    } catch {
      toastErr(s.errors.refresh);
    } finally {
      setBusy(false);
    }
  }

  function requestBill(tableName: string) {
    setBillRequested((current) => new Set(current).add(tableName));
  }

  async function syncMenu() {
    if (busy) return;
    setBusy(true);
    try {
      const result = await quickSyncBarMenu();
      if (!result.ok) {
        toastErr(result.error);
        return;
      }
      toastOk(`${s.settings.syncMenu} ✓`);
      router.refresh();
    } catch {
      toastErr(s.errors.refresh);
    } finally {
      setBusy(false);
    }
  }

  const goto = (next: BarPosSection) => {
    setSection(next);
    setDetailProduct(null);
  };

  // Stored check items only carry a text description ("CODE · Name · mods"),
  // so thumbnails resolve back to the catalog product by name/code match —
  // the same glyph then appears on cards, cart, detail and check lists.
  function iconFor(description: string): string {
    const product = data.products.find(
      (candidate) => description === candidate.name || description.includes(candidate.name) || (candidate.code ? description.includes(candidate.code) : false),
    );
    return product?.icon ?? "receipt";
  }

  const ctrl: BarPosController = {
    data: { ...data, tables, tableLayout },
    s,
    money,
    formatTime,
    formatDate,
    cart,
    cartTableName,
    setCartTableName,
    addToCart,
    updateQuantity,
    removeLine,
    clearCart,
    cartTotals,
    orderNote,
    serviceRatePercent,
    setServiceRatePercent,
    discountPercent,
    setDiscountPercent,
    sendOrder,
    sendOrderToRoom,
    detailProduct,
    openProductDetail: setDetailProduct,
    closeProductDetail: () => setDetailProduct(null),
    checks,
    checkForTable,
    selectedTableId,
    setSelectedTableId,
    billRequested,
    requestBill,
    moveCheck,
    payCheckId,
    setPayCheckId,
    settleCheck,
    voidCheck,
    selectedReservationId,
    setSelectedReservationId,
    syncMenu,
    iconFor,
    busy,
    toastOk,
    toastErr,
    goto,
    searchQuery,
    savePosTheme,
    saveTableLayout,
    openReceipt: setReceipt,
  };

  const topActions = (
    <div className="relative flex items-center gap-2">
      <PosButton onClick={() => (setNotePopover((v) => !v), setDiscountPopover(false), setMorePopover(false))} className="hidden sm:inline-flex">
        <PosIcon name="note" /> {s.topbar.addNote}
      </PosButton>
      <PosButton onClick={() => (setDiscountPopover((v) => !v), setNotePopover(false), setMorePopover(false))} className="hidden sm:inline-flex">
        <PosIcon name="percent" /> {s.topbar.discount}
      </PosButton>
      <PosButton onClick={() => (setMorePopover((v) => !v), setNotePopover(false), setDiscountPopover(false))}>
        <PosIcon name="dots" /> {s.topbar.more}
      </PosButton>

      {notePopover ? (
        <div className="absolute right-0 top-12 z-50 w-72 rounded-2xl border border-[var(--pos-border-strong)] bg-[var(--pos-panel)] p-3 shadow-[var(--pos-shadow)]">
          <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-[var(--pos-text-dim)]">{s.topbar.addNote}</p>
          <textarea
            value={orderNote}
            onChange={(event) => setOrderNote(event.target.value)}
            rows={3}
            maxLength={150}
            placeholder={s.topbar.orderNotePlaceholder}
            className="w-full rounded-xl border p-2.5 text-sm outline-none focus:border-[var(--pos-border-active)]"
          />
          <div className="mt-2 flex justify-end">
            <PosButton variant="gold" className="min-h-9 px-3 text-xs" onClick={() => setNotePopover(false)}>
              {s.topbar.close}
            </PosButton>
          </div>
        </div>
      ) : null}

      {discountPopover ? (
        <div className="absolute right-0 top-12 z-50 w-72 rounded-2xl border border-[var(--pos-border-strong)] bg-[var(--pos-panel)] p-3 shadow-[var(--pos-shadow)]">
          <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-[var(--pos-text-dim)]">{s.topbar.discountTitle}</p>
          <div className="grid grid-cols-4 gap-1.5">
            {[0, 5, 10, 15].map((value) => (
              <PosButton
                key={value}
                variant={discountPercent === value ? "gold" : "outline"}
                className="min-h-10 px-0 text-sm"
                onClick={() => setDiscountPercent(value)}
              >
                %{value}
              </PosButton>
            ))}
          </div>
          <p className="mt-2 text-[11px] text-[var(--pos-text-faint)]">{s.topbar.discountHint}</p>
          <div className="mt-2 flex items-center justify-between">
            <span className="text-[11px] text-[var(--pos-text-dim)]">
              {s.payments.discountApproval}: {s.payments.approvedByGm} ✓
            </span>
            <PosButton variant="gold" className="min-h-9 px-3 text-xs" onClick={() => setDiscountPopover(false)}>
              {s.topbar.close}
            </PosButton>
          </div>
        </div>
      ) : null}

      {morePopover ? (
        <div className="absolute right-0 top-12 z-50 w-60 rounded-2xl border border-[var(--pos-border-strong)] bg-[var(--pos-panel)] p-2 shadow-[var(--pos-shadow)]">
          {data.staff.canPostManual ? (
            <button
              type="button"
              className="block w-full rounded-xl px-3 py-2.5 text-left text-sm text-[var(--pos-text)] transition hover:bg-[var(--pos-card)]"
              onClick={() => (setManualOpen(true), setMorePopover(false))}
            >
              ＋ {s.manual.trigger}
            </button>
          ) : null}
          <Link
            href="/pos"
            className="block rounded-xl px-3 py-2.5 text-sm text-[var(--pos-text)] transition hover:bg-[var(--pos-card)]"
            onClick={() => setMorePopover(false)}
          >
            {s.settings.posAdmin}
          </Link>
          <Link
            href="/dashboard"
            className="block rounded-xl px-3 py-2.5 text-sm text-[var(--pos-text)] transition hover:bg-[var(--pos-card)]"
            onClick={() => setMorePopover(false)}
          >
            ← {s.backToPms}
          </Link>
        </div>
      ) : null}
    </div>
  );

  return (
    <div className="pos-theme-root h-screen" style={posThemeStyle(posTheme)}>
      <PosShell
      s={s}
      hotelName={data.hotel.name}
      language={data.language}
      timezone={data.hotel.timezone}
      staffName={data.staff.name}
      staffRole={s.roles[data.staff.role] ?? s.roles.staff}
      section={section}
      onSectionChange={goto}
      searchQuery={searchQuery}
      onSearchChange={setSearchQuery}
      topActions={topActions}
    >
      {section === "order" && detailProduct ? (
        <ProductDetailScreen ctrl={ctrl} product={detailProduct} />
      ) : section === "order" ? (
        <OrderScreen ctrl={ctrl} />
      ) : section === "tables" ? (
        <TablesScreen ctrl={ctrl} />
      ) : section === "roomCharge" ? (
        <RoomChargeScreen ctrl={ctrl} />
      ) : section === "payments" ? (
        <PaymentsScreen ctrl={ctrl} />
      ) : section === "reservations" ? (
        <ReservationsScreen ctrl={ctrl} />
      ) : section === "reports" ? (
        <ReportsScreen ctrl={ctrl} />
      ) : section === "stock" ? (
        <StockScreen ctrl={ctrl} />
      ) : (
        <SettingsScreen ctrl={ctrl} />
      )}

        {toast ? <PosToast kind={toast.kind} text={toast.text} /> : null}
        {receipt ? <ReceiptModal ctrl={ctrl} payload={receipt} onClose={() => setReceipt(null)} /> : null}
        {manualOpen && data.staff.canPostManual ? (
          <ManualLineModal s={s} revenueCodes={data.revenueCodes} onSubmit={addManualLine} onClose={() => setManualOpen(false)} />
        ) : null}
      </PosShell>
    </div>
  );
}
