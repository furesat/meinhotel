/* eslint-disable @typescript-eslint/no-explicit-any */
// Dedicated Bar POS terminal (/bar-pos). Loads all PMS context server-side
// (products, tables, open checks, in-house guests, folio balances, today's
// settled sales) and hands a serializable bootstrap to the client terminal.

import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getCurrentHotel, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getAppLanguage } from "@/lib/i18n";
import { hotelToday } from "@/lib/front-office/metrics";
import { posCheckTotals, posLineGross } from "@/lib/pos/totals";
import { buildReservationFolioBalances } from "@/lib/payments/folio";
import { getBarCatalogEnrichment, getDemoProducts, getDemoTables } from "@/lib/pos/bar-demo";
import { hasCompleteRows } from "@/lib/finance/complete-read";
import { hotelDayWindow } from "@/lib/payments/cash-closing";
import {
  categoryIcon,
  mapCategory,
  type BarPosBootstrap,
  type BarPosCategoryKey,
  type BarPosDailyStats,
  type BarPosOpenCheck,
  type BarPosProduct,
  type BarPosReservation,
  type BarPosSettledItem,
  type BarPosFloorElement,
  type BarPosFloorLayout,
  type BarPosTable,
  type BarPosTableArea,
  type BarPosTableShape,
} from "@/lib/pos/bar-types";
import { BarPosApp } from "@/components/pos/bar/bar-pos-app";
import { parsePosThemeConfig } from "@/lib/pos/theme";
import { getFrontOfficeCapabilities } from "@/server/actions/capabilities";
import { isCapabilityReady } from "@/lib/front-office/capabilities";

export const metadata: Metadata = {
  title: "Bar POS",
  description: "Dedicated hotel bar point-of-sale terminal",
  robots: { index: false },
};

function guestName(g: any): string {
  if (!g) return "—";
  return (g.company_name || [g.first_name, g.last_name].filter(Boolean).join(" ") || "—").trim();
}

function staffNameFromEmail(email: string | null | undefined): string {
  const local = (email ?? "").split("@")[0] ?? "";
  if (!local) return "—";
  return local
    .split(/[._-]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toLocaleUpperCase("tr") + part.slice(1))
    .join(" ");
}

function tableArea(name: string): BarPosTableArea {
  const value = name.toLocaleLowerCase("tr");
  if (/^bar\b|bar\s*\d/.test(value)) return "bar";
  if (/teras|terrace|terrasse/.test(value)) return "terrace";
  if (/vip|lounge/.test(value)) return "vip";
  return "salon";
}

function tableShape(index: number): BarPosTableShape {
  return (["round", "square", "rectangle", "banquet", "oval", "highTop", "sofa", "booth"] as const)[index % 8];
}

function normalizeLayoutTable(table: BarPosTable, index: number): BarPosTable {
  return {
    ...table,
    shape: table.shape ?? tableShape(index),
    x: Number.isFinite(table.x) ? table.x : 8 + (index % 4) * 22,
    y: Number.isFinite(table.y) ? table.y : 12 + Math.floor(index / 4) * 24,
    w: Number.isFinite(table.w) ? table.w : 16,
    h: Number.isFinite(table.h) ? table.h : 16,
    zone: table.zone ?? null,
    rotation: Number.isFinite(table.rotation) ? table.rotation : 0,
    zIndex: Number.isFinite(table.zIndex) ? table.zIndex : index + 20,
    locked: Boolean(table.locked),
  };
}

function parseTableLayout(settings: unknown, fallbackTables: BarPosTable[]): BarPosFloorLayout {
  const root = settings && typeof settings === "object" && !Array.isArray(settings) ? settings as Record<string, unknown> : {};
  const raw = root.posTableLayout && typeof root.posTableLayout === "object" && !Array.isArray(root.posTableLayout) ? root.posTableLayout as Record<string, unknown> : {};
  const rawTables = Array.isArray(raw.tables) ? raw.tables as Partial<BarPosTable>[] : [];
  const byId = new Map(rawTables.filter((table) => typeof table.id === "string").map((table) => [table.id!, table]));
  const merged = fallbackTables.map((table, index) => normalizeLayoutTable({ ...table, ...(byId.get(table.id) ?? {}) }, index));
  const extras = rawTables.filter((table) => typeof table.id === "string" && !fallbackTables.some((base) => base.id === table.id));
  const extraTables = extras.map((table, index) => normalizeLayoutTable({
    id: table.id!, demo: true, name: String(table.name ?? `T${index + 1}`), capacity: Number(table.capacity ?? 4), area: (table.area ?? "salon") as BarPosTableArea,
    shape: (table.shape ?? "round") as BarPosTableShape, x: Number(table.x ?? 10), y: Number(table.y ?? 10), w: Number(table.w ?? 16), h: Number(table.h ?? 16), zone: typeof table.zone === "string" ? table.zone : null, rotation: Number(table.rotation ?? 0), zIndex: Number(table.zIndex ?? index + 20), locked: Boolean(table.locked),
  }, merged.length + index));
  const rawElements = Array.isArray(raw.elements) ? raw.elements as Partial<BarPosFloorElement>[] : [];
  const styleSet = new Set(["solid", "dashed", "soft", "glass", "rail", "plant"]);
  const toneSet = new Set(["gold", "green", "purple", "rose", "slate"]);
  const areaSet = new Set(["salon", "terrace", "vip", "bar"]);
  // Runtime migration: v1 elements had no per-area assignment — they land in "salon".
  const elements = rawElements.flatMap((element): BarPosFloorElement[] => typeof element.id === "string" && typeof element.kind === "string" ? [{
    id: element.id, kind: element.kind as BarPosFloorElement["kind"], label: String(element.label ?? ""),
    area: (element.area && areaSet.has(element.area) ? element.area : "salon") as BarPosTableArea,
    x: Number(element.x ?? 8), y: Number(element.y ?? 8), w: Number(element.w ?? 20), h: Number(element.h ?? 8),
    rotation: Number(element.rotation ?? 0), zIndex: Number(element.zIndex ?? 10), locked: Boolean(element.locked),
    style: element.style && styleSet.has(element.style) ? element.style : "solid",
    opacity: Number(element.opacity ?? 18),
    fontSize: Number.isFinite(element.fontSize) ? Number(element.fontSize) : 18,
    tone: (element.tone && toneSet.has(element.tone) ? element.tone : "gold") as BarPosFloorElement["tone"],
  }] : []);
  return { version: 2, tables: [...merged, ...extraTables], elements };
}

export default async function BarPosPage() {
  const user = await requireUser();
  const hotel = await getCurrentHotel(user.id);
  if (!hotel) redirect("/dashboard");
  const language = await getAppLanguage();
  const supabase = await createClient();

  const today = hotelToday(hotel.timezone);
  const { start: settledFrom, end: settledTo } = hotelDayWindow(today, hotel.timezone);
  const localHour = (iso: string) =>
    Number(new Intl.DateTimeFormat("en-GB", { timeZone: hotel.timezone, hour: "2-digit", hourCycle: "h23" }).format(new Date(iso)));

  const queryProducts = () =>
    (supabase.from("products") as any)
      .select("id, code, name, category, unit_price_gross_cents, price_gross_cents, departments(code), revenue_codes(tax_rates(rate_percent))", { count: "exact" })
      .eq("hotel_id", hotel.id)
      .eq("is_active", true)
      .order("sort_order")
      .order("name");
  const queryOutlets = () =>
    (supabase.from("pos_outlets" as never) as any)
      .select("id, code, name", { count: "exact" })
      .eq("hotel_id", hotel.id)
      .eq("active", true)
      .order("code");
  const queryRevenueCodes = () =>
    (supabase.from("revenue_codes" as never) as any)
      .select("id, code, name", { count: "exact" })
      .eq("hotel_id", hotel.id)
      .eq("is_active", true)
      .eq("posts_to_folio", true)
      .order("code");
  const queryTables = () =>
    (supabase.from("pos_tables" as never) as any)
      .select("id, name, capacity, active, sort_order", { count: "exact" })
      .eq("hotel_id", hotel.id)
      .eq("active", true)
      .order("sort_order")
      .order("name");

  const [productsRes, outletsRes, tablesRes, revenueCodesRes, openRes, settledRes, reservationsRes, memberRes] =
    await Promise.all([
      queryProducts(),
      queryOutlets(),
      queryTables(),
      queryRevenueCodes(),
      (supabase.from("pos_checks" as never) as any)
        .select(
          "id, table_label, reservation_id, opened_at, reservations(rooms(number), guests(first_name,last_name,company_name)), pos_check_items(id, description, quantity, unit_price_gross_cents, tax_rate_percent, line_gross_cents, created_at)",
          { count: "exact" },
        )
        .eq("hotel_id", hotel.id)
        .eq("status", "open")
        .order("opened_at", { ascending: false }),
      (supabase.from("pos_checks" as never) as any)
        .select("id, table_label, settlement_method, settled_at, pos_check_items(description, quantity, unit_price_gross_cents, tax_rate_percent, line_gross_cents)", { count: "exact" })
        .eq("hotel_id", hotel.id)
        .eq("status", "settled")
        .gte("settled_at", settledFrom)
        .lt("settled_at", settledTo),
      supabase
        .from("reservations")
        .select(
          "id, status, check_in, check_out, adults, children, folio_locked, rooms(number, room_categories(name)), guests(first_name, last_name, company_name, vip, email, phone)",
          { count: "exact" },
        )
        .eq("hotel_id", hotel.id)
        .in("status", ["confirmed", "checked_in"])
        .order("check_in", { ascending: false })
        .limit(300),
      supabase.from("hotel_members").select("role").eq("hotel_id", hotel.id).eq("user_id", user.id).maybeSingle(),
    ]);
  // Room-charge balances are only needed for the loaded reservations — scope
  // the payments/folio queries to their ids instead of the hotel's entire
  // payment history (which grows without bound over time).
  const posReservationIds = ((reservationsRes.data ?? []) as { id: string }[]).map((r) => r.id);
  const [paymentsRes, folioRes] = posReservationIds.length
    ? await Promise.all([
        supabase
          .from("payments")
          .select("reservation_id, type, amount_cents", { count: "exact" })
          .eq("hotel_id", hotel.id)
          .in("reservation_id", posReservationIds),
        (supabase.from("folio_entries" as never) as any)
          .select("reservation_id, entry_type, amount_cents", { count: "exact" })
          .eq("hotel_id", hotel.id)
          .in("reservation_id", posReservationIds),
      ])
    : [
        { data: [], error: null, count: 0 },
        { data: [], error: null, count: 0 },
      ];

  if (memberRes.error || !memberRes.data || ![productsRes, outletsRes, tablesRes, revenueCodesRes, openRes, settledRes, reservationsRes, paymentsRes, folioRes].every(hasCompleteRows)) {
    const message = language === "de" ? "POS-Daten sind unvollständig. Bitte neu laden." : language === "tr" ? "POS verileri eksik. Lütfen yeniden yükleyin." : "POS data is incomplete. Please reload.";
    return <p role="alert" className="p-6 text-red-700">{message}</p>;
  }

  // ---- Products (real catalog; bar-relevant only) ----------------------------
  // A product belongs on the bar terminal when its free-text category maps to
  // a bar tab, or when it sits in a bar-facing department (BAR / RESTAURANT /
  // MINIBAR / POS). Spa, laundry, accommodation etc. stay off the terminal.
  const POS_DEPARTMENT_CODES = new Set(["BAR", "RESTAURANT", "MINIBAR", "POS"]);
  const enrichment = getBarCatalogEnrichment(language);
  const toBarProducts = (rows: any[]): BarPosProduct[] =>
    rows.flatMap((p) => {
      const strict = mapCategory(p.category);
      const departmentCode = p.departments?.code ?? null;
      const category: BarPosCategoryKey | null =
        strict ?? (departmentCode && POS_DEPARTMENT_CODES.has(departmentCode) ? "snack" : null);
      if (!category) return [];
      const extra = enrichment.get(p.name ?? "");
      return [
        {
          id: p.id,
          demo: false,
          code: p.code ?? null,
          name: p.name ?? "—",
          category,
          priceCents: Number(p.price_gross_cents ?? p.unit_price_gross_cents ?? 0),
          taxRatePercent: Number(p.revenue_codes?.tax_rates?.rate_percent ?? 0),
          icon: extra?.icon ?? categoryIcon(category),
          description: null,
          prepMinutes: null,
          portion: null,
          ingredients: null,
          allergens: null,
          pairing: null,
          popular: false,
        },
      ];
    });
  const toTables = (rows: any[]): BarPosTable[] =>
    rows.map((t, index) => normalizeLayoutTable({
      id: t.id,
      demo: false,
      name: t.name,
      capacity: Number(t.capacity ?? 4),
      area: tableArea(String(t.name ?? "")),
      shape: tableShape(index),
      x: 0,
      y: 0,
      w: 16,
      h: 16,
      zone: null,
    }, index));

  // Configuration is explicit; never seed operational catalog rows during a page read.
  const barProducts = toBarProducts((productsRes.data ?? []) as any[]);
  const realTables = toTables((tablesRes.data ?? []) as any[]);
  const outlets = (outletsRes.data ?? []) as any[];

  // Absolute last resort (seed blocked, e.g. missing migration): a clearly
  // badged sample catalog so the terminal never renders empty.
  const productsAreDemo = barProducts.length === 0;
  const products = productsAreDemo ? getDemoProducts(language, hotel.currency) : barProducts;
  const tablesAreDemo = realTables.length === 0;
  const baseTables = tablesAreDemo ? getDemoTables(language).map((table, index) => normalizeLayoutTable(table as BarPosTable, index)) : realTables;
  const tableLayout = parseTableLayout(hotel.settings, baseTables);
  const tables = tableLayout.tables;

  // ---- Open checks -----------------------------------------------------------
  const openChecks: BarPosOpenCheck[] = ((openRes.data ?? []) as any[]).map((c) => ({
    id: c.id,
    tableLabel: c.table_label ?? null,
    reservationId: c.reservation_id ?? null,
    roomNumber: c.reservations?.rooms?.number ?? null,
    guestName: c.reservations ? guestName(c.reservations.guests) : null,
    openedAt: c.opened_at,
    items: ((c.pos_check_items ?? []) as any[])
      .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)))
      .map((it) => ({
        id: it.id,
        description: it.description,
        quantity: Number(it.quantity),
        unitPriceCents: Number(it.unit_price_gross_cents),
        taxRatePercent: Number(it.tax_rate_percent ?? 0),
        lineGrossCents: Math.round(Number(it.line_gross_cents ?? it.unit_price_gross_cents * it.quantity)),
      })),
  }));

  // ---- In-house guests + folio balances --------------------------------------
  const balances = buildReservationFolioBalances((paymentsRes.data ?? []) as any[], (folioRes.data ?? []) as any[]);
  const reservations: BarPosReservation[] = ((reservationsRes.data ?? []) as any[]).map((r) => ({
    id: r.id,
    status: r.status,
    roomNumber: r.rooms?.number ?? null,
    roomCategory: r.rooms?.room_categories?.name ?? null,
    guestName: guestName(r.guests),
    vip: Boolean(r.guests?.vip),
    checkIn: r.check_in,
    checkOut: r.check_out,
    adults: Number(r.adults ?? 0),
    children: Number(r.children ?? 0),
    balanceCents: balances[r.id]?.balance ?? 0,
    folioLocked: Boolean(r.folio_locked),
    email: r.guests?.email ?? null,
    phone: r.guests?.phone ?? null,
  }));

  // ---- Today's settled sales --------------------------------------------------
  const settled = (settledRes.data ?? []) as any[];
  const byMethodCents: Record<"room" | "cash" | "card", number> = { room: 0, cash: 0, card: 0 };
  const hourlyCents = Array.from({ length: 24 }, () => 0);
  const sellerMap = new Map<string, { quantity: number; grossCents: number }>();
  let totalCents = 0;
  const recent: BarPosDailyStats["recent"] = [];
  for (const c of settled) {
    const items = (c.pos_check_items ?? []) as any[];
    const totals = posCheckTotals(items);
    totalCents += totals.grossCents;
    const method = (c.settlement_method ?? "cash") as "room" | "cash" | "card";
    byMethodCents[method] = (byMethodCents[method] ?? 0) + totals.grossCents;
    hourlyCents[localHour(c.settled_at)] += totals.grossCents;
    for (const it of items) {
      const key = String(it.description ?? "—");
      const prev = sellerMap.get(key) ?? { quantity: 0, grossCents: 0 };
      sellerMap.set(key, {
        quantity: prev.quantity + Number(it.quantity ?? 0),
        grossCents: prev.grossCents + Math.round(posLineGross(it)),
      });
    }
    recent.push({
      id: c.id,
      settledAt: c.settled_at,
      method,
      totalCents: totals.grossCents,
      itemCount: totals.itemCount,
      tableLabel: c.table_label ?? null,
    });
  }
  recent.sort((a, b) => String(b.settledAt).localeCompare(String(a.settledAt)));
  const topSellers: BarPosSettledItem[] = [...sellerMap.entries()]
    .map(([description, v]) => ({ description, quantity: v.quantity, lineGrossCents: v.grossCents }))
    .sort((a, b) => b.lineGrossCents - a.lineGrossCents)
    .slice(0, 6);

  const categoryCounts: Partial<Record<BarPosCategoryKey, number>> = {};
  for (const p of products) categoryCounts[p.category] = (categoryCounts[p.category] ?? 0) + 1;

  const memberRole = (memberRes.data as { role?: string } | null)?.role ?? "staff";
  const canManagePosTheme = ["owner", "admin", "general_manager", "manager"].includes(memberRole);
  // Manual/override lines are owner/manager only — the RPC enforces this too.
  const canPostManual = ["owner", "manager"].includes(memberRole);
  const revenueCodes = ((revenueCodesRes.data ?? []) as any[]).map((rc) => ({
    id: rc.id,
    code: rc.code ?? null,
    name: rc.name ?? rc.code ?? "—",
  }));
  const posTheme = parsePosThemeConfig(hotel.settings);
  // Capability-gated atomic product posting: only ON when the RPC is applied.
  // Fails closed to the legacy per-line path when the probe/RPC is unavailable.
  const capabilities = await getFrontOfficeCapabilities();
  const atomicProductItems = isCapabilityReady(capabilities, "posAtomicProductItems");
  // Capability-gated atomic COMPLETE-BASKET save (catalog + manual + notes in one
  // transaction). Fails closed: when unavailable the terminal blocks mixed baskets
  // rather than partially posting them.
  const atomicBasket = isCapabilityReady(capabilities, "posAtomicBasket");

  const bootstrap: BarPosBootstrap = {
    hotel: { id: hotel.id, name: hotel.name, currency: hotel.currency, timezone: hotel.timezone },
    staff: { name: staffNameFromEmail(user.email), role: memberRole, canManagePosTheme, canPostManual },
    language,
    products,
    productsAreDemo,
    tables,
    tableLayout,
    tablesAreDemo,
    outletId: outlets.find((o) => o.code === "BAR")?.id ?? outlets[0]?.id ?? null,
    revenueCodes,
    openChecks,
    reservations,
    daily: { totalCents, settledCount: settled.length, byMethodCents, hourlyCents, topSellers, recent: recent.slice(0, 8) },
    categoryCounts,
    posTheme,
    atomicProductItems,
    atomicBasket,
  };

  return <BarPosApp data={bootstrap} />;
}
