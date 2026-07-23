/* eslint-disable @typescript-eslint/no-explicit-any */
"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getCurrentHotel, getCurrentMembership, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getAppLanguage } from "@/lib/i18n";
import { appErrorMessage, toSafeErrorMessage } from "@/lib/app-errors";
import {
  asAtomicItemsErrorCode,
  atomicItemsMessage,
  mapAtomicItemsError,
  type AtomicItemsErrorCode,
} from "@/lib/pos/atomic-product-items";
import {
  asBasketErrorCode,
  basketMessage,
  mapBasketError,
  type BasketErrorCode,
} from "@/lib/pos/atomic-basket";
import { normalizeHex, POS_THEME_PRESETS, POS_THEME_VERSION, type PosThemePresetId } from "@/lib/pos/theme";
import type { BarPosFloorElementStyle, BarPosFloorLayout, BarPosTableArea, BarPosTableShape, BarPosZoneTone } from "@/lib/pos/bar-types";
import {
  addPosItemFromProductSchema,
  addPosItemManualSchema,
  addPosProductItemsSchema,
  openPosCheckSchema,
  posCheckIdSchema,
  posItemIdSchema,
  posOutletSchema,
  savePosBasketSchema,
  settlePosCheckSchema,
  updatePosItemQuantitySchema,
  updatePosOutletSchema,
  type SavePosBasketLine,
} from "@/lib/validations/pos";
import { actionError, describeDbError, formString } from "@/server/actions/helpers";
import { seedHotelDefaults } from "@/server/seed-hotel-defaults";

const listPath = "/pos";
const checkPath = (id: string) => `/pos/checks/${id}`;
// Outlet administration now lives in Settings → POS Definitions.
const outletSettingsPath = "/settings?section=pos-definitions";


export async function quickUpdatePosTheme(input: { preset: PosThemePresetId; customAccent: string }) {
  const user = await requireUser();
  const hotel = await getCurrentHotel(user.id);
  if (!hotel) return { ok: false as const, error: "Create a hotel first." };
  const supabase = await createClient();
  const { data: member } = await supabase.from("hotel_members").select("role").eq("hotel_id", hotel.id).eq("user_id", user.id).maybeSingle();
  const role = (member as { role?: string } | null)?.role ?? "staff";
  if (!["owner", "admin", "general_manager", "manager"].includes(role)) return { ok: false as const, error: "Permission denied." };
  const presetIds = new Set<string>([...POS_THEME_PRESETS.map((preset) => preset.id), "custom"]);
  if (!presetIds.has(input.preset)) return { ok: false as const, error: "Invalid POS theme." };
  const customAccent = normalizeHex(input.customAccent);
  if (!customAccent) return { ok: false as const, error: "Invalid HEX color." };
  const currentSettings = hotel.settings && typeof hotel.settings === "object" && !Array.isArray(hotel.settings) ? (hotel.settings as Record<string, unknown>) : {};
  const posTheme = { preset: input.preset, customAccent, mode: "dark", version: POS_THEME_VERSION, updatedAt: new Date().toISOString() };
  const { error } = await supabase.from("hotels").update({ settings: { ...currentSettings, posTheme } }).eq("id", hotel.id);
  if (error) return { ok: false as const, error: toSafeErrorMessage(new Error(error.message ?? "")) };
  revalidatePath("/bar-pos");
  return { ok: true as const, posTheme };
}

export async function quickUpdatePosTableLayout(input: BarPosFloorLayout) {
  const user = await requireUser();
  const hotel = await getCurrentHotel(user.id);
  if (!hotel) return { ok: false as const, error: "Create a hotel first." };
  const supabase = await createClient();
  const { data: member } = await supabase.from("hotel_members").select("role").eq("hotel_id", hotel.id).eq("user_id", user.id).maybeSingle();
  const role = (member as { role?: string } | null)?.role ?? "staff";
  if (!["owner", "admin", "general_manager", "manager"].includes(role)) return { ok: false as const, error: "Permission denied." };
  const areaSet = new Set<BarPosTableArea>(["salon", "terrace", "vip", "bar"]);
  const shapeSet = new Set<BarPosTableShape>(["round", "square", "rectangle", "banquet", "oval", "highTop", "sofa", "booth"]);
  const styleSet = new Set<BarPosFloorElementStyle>(["solid", "dashed", "soft", "glass", "rail", "plant"]);
  const toneSet = new Set<BarPosZoneTone>(["gold", "green", "purple", "rose", "slate"]);
  const tables = (input.tables ?? []).slice(0, 120).map((table, index) => ({
    id: String(table.id || `layout-${index}`).slice(0, 80),
    demo: Boolean(table.demo),
    name: String(table.name || `T${index + 1}`).slice(0, 80),
    capacity: Math.max(1, Math.min(40, Math.round(Number(table.capacity ?? 4)))),
    area: areaSet.has(table.area) ? table.area : "salon",
    shape: shapeSet.has(table.shape ?? "round") ? table.shape ?? "round" : "round",
    x: Math.max(0, Math.min(100, Number(table.x ?? 10))),
    y: Math.max(0, Math.min(100, Number(table.y ?? 10))),
    w: Math.max(4, Math.min(72, Number(table.w ?? 16))),
    h: Math.max(4, Math.min(72, Number(table.h ?? 16))),
    zone: table.zone ? String(table.zone).slice(0, 80) : null,
    rotation: Math.max(-180, Math.min(180, Number(table.rotation ?? 0))),
    zIndex: Math.max(0, Math.min(999, Math.round(Number(table.zIndex ?? index + 20)))),
    locked: Boolean(table.locked),
  }));
  const elements = (input.elements ?? []).slice(0, 160).map((element, index) => ({
    id: String(element.id || `element-${index}`).slice(0, 80),
    kind: (["wall", "divider", "zone", "label"] as const).includes(element.kind) ? element.kind : "label",
    label: String(element.label ?? "").slice(0, 80),
    area: element.area && areaSet.has(element.area) ? element.area : "salon",
    x: Math.max(0, Math.min(100, Number(element.x ?? 10))),
    y: Math.max(0, Math.min(100, Number(element.y ?? 10))),
    w: Math.max(1, Math.min(100, Number(element.w ?? 20))),
    h: Math.max(1, Math.min(100, Number(element.h ?? 8))),
    rotation: Math.max(-180, Math.min(180, Number(element.rotation ?? 0))),
    zIndex: Math.max(0, Math.min(999, Math.round(Number(element.zIndex ?? index + 10)))),
    locked: Boolean(element.locked),
    style: styleSet.has(element.style ?? "solid") ? element.style ?? "solid" : "solid",
    opacity: Math.max(4, Math.min(60, Number(element.opacity ?? 18))),
    fontSize: Math.max(10, Math.min(64, Number(element.fontSize ?? 18))),
    tone: element.tone && toneSet.has(element.tone) ? element.tone : "gold",
  }));
  const posTableLayout: BarPosFloorLayout = { version: 2, tables, elements };
  const currentSettings = hotel.settings && typeof hotel.settings === "object" && !Array.isArray(hotel.settings) ? (hotel.settings as Record<string, unknown>) : {};
  const { error } = await supabase.from("hotels").update({ settings: { ...currentSettings, posTableLayout } }).eq("id", hotel.id);
  if (error) return { ok: false as const, error: toSafeErrorMessage(new Error(error.message ?? "")) };
  revalidatePath("/bar-pos");
  return { ok: true as const, tableLayout: posTableLayout };
}

// ---- Quick (JSON) actions --------------------------------------------------
// Called from the POS check panel via fetch-style invocation. They return a
// result object instead of redirecting so the client can update optimistically
// without a full page round-trip per tap.

export type PosQuickItem = {
  id: string;
  product_id: string | null;
  description: string;
  quantity: number;
  unit_price_gross_cents: number;
  tax_rate_percent: number;
  line_gross_cents: number | null;
  created_at: string;
};

export type PosQuickResult =
  | { ok: true; items: PosQuickItem[]; addedItemId?: string }
  | { ok: false; error: string };

const QUICK_ITEM_COLUMNS = "id, product_id, description, quantity, unit_price_gross_cents, tax_rate_percent, line_gross_cents, created_at";

async function quickContext(checkId: string): Promise<
  | { ok: true; hotelId: string; timezone: string; supabase: any; checkReservationId: string | null }
  | { ok: false; error: string }
> {
  const user = await requireUser();
  const hotel = await getCurrentHotel(user.id);
  if (!hotel) return { ok: false, error: "Create a hotel first." };
  const supabase = await createClient();
  const { data, error } = await (supabase.from("pos_checks" as never) as any)
    .select("id, status, reservation_id")
    .eq("id", checkId)
    .eq("hotel_id", hotel.id)
    .maybeSingle();
  if (error) return { ok: false, error: toSafeErrorMessage(new Error(error.message ?? "")) };
  if (!data) return { ok: false, error: "Check not found." };
  if (data.status !== "open") return { ok: false, error: "This check is already closed." };
  return { ok: true, hotelId: hotel.id, timezone: hotel.timezone, supabase, checkReservationId: data.reservation_id ?? null };
}

async function quickListItems(supabase: any, hotelId: string, checkId: string): Promise<PosQuickItem[]> {
  const { data } = await (supabase.from("pos_check_items" as never) as any)
    .select(QUICK_ITEM_COLUMNS)
    .eq("check_id", checkId)
    .eq("hotel_id", hotelId)
    .order("created_at");
  return (data ?? []) as PosQuickItem[];
}

export async function quickAddPosItemFromProduct(input: { check_id: string; product_id: string; quantity: number }): Promise<PosQuickResult> {
  const parsed = addPosItemFromProductSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid item." };
  const ctx = await quickContext(parsed.data.check_id);
  if (!ctx.ok) return ctx;
  const { data: product, error: productError } = await (ctx.supabase.from("products") as any)
    .select("name, code, unit_price_gross_cents, price_gross_cents, department_id, revenue_code_id, revenue_codes(department_id, tax_rates(rate_percent))")
    .eq("id", parsed.data.product_id)
    .eq("hotel_id", ctx.hotelId)
    .maybeSingle();
  if (productError) return { ok: false, error: toSafeErrorMessage(new Error(productError.message ?? "")) };
  if (!product) return { ok: false, error: "Product not found." };
  const revenueCode = product.revenue_codes as { department_id?: string | null; tax_rates?: { rate_percent?: number | null } | null } | null;
  const unitGross = Number(product.price_gross_cents ?? product.unit_price_gross_cents ?? 0);
  const { data: inserted, error } = await (ctx.supabase.from("pos_check_items" as never) as any)
    .insert({
      hotel_id: ctx.hotelId,
      check_id: parsed.data.check_id,
      product_id: parsed.data.product_id,
      revenue_code_id: product.revenue_code_id ?? null,
      department_id: product.department_id ?? revenueCode?.department_id ?? null,
      description: [product.code, product.name].filter(Boolean).join(" · ") || product.name,
      quantity: parsed.data.quantity,
      unit_price_gross_cents: unitGross,
      tax_rate_percent: Number(revenueCode?.tax_rates?.rate_percent ?? 0),
      line_gross_cents: Math.round(unitGross * parsed.data.quantity),
    })
    .select("id")
    .single();
  if (error) return { ok: false, error: describeDbError(error, "Could not add item.") };
  return { ok: true, items: await quickListItems(ctx.supabase, ctx.hotelId, parsed.data.check_id), addedItemId: inserted?.id };
}

export async function quickAddPosItemManual(input: { check_id: string; description: string; quantity: string; unit_price: string; tax_rate_percent: string }): Promise<PosQuickResult> {
  const parsed = addPosItemManualSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid item." };
  const ctx = await quickContext(parsed.data.check_id);
  if (!ctx.ok) return ctx;
  const { data: inserted, error } = await (ctx.supabase.from("pos_check_items" as never) as any)
    .insert({
      hotel_id: ctx.hotelId,
      check_id: parsed.data.check_id,
      description: parsed.data.description,
      quantity: parsed.data.quantity,
      unit_price_gross_cents: parsed.data.unit_price_gross_cents,
      tax_rate_percent: parsed.data.tax_rate_percent,
      line_gross_cents: Math.round(parsed.data.unit_price_gross_cents * parsed.data.quantity),
    })
    .select("id")
    .single();
  if (error) return { ok: false, error: describeDbError(error, "Could not add item.") };
  return { ok: true, items: await quickListItems(ctx.supabase, ctx.hotelId, parsed.data.check_id), addedItemId: inserted?.id };
}

// ---- Atomic catalog product-item posting (capability-gated) -----------------
// One transactional RPC that adds ONE or MANY catalog product lines to an
// existing OPEN check — all lines or none. The client sends only product ids +
// quantities; the RPC re-derives price/tax/department/revenue-code/description
// server-side, validates eligibility, and uses the registry idempotency
// (operation_type = 'pos_add_product_items'). Manual/custom-price lines are NOT
// routed here. When the capability is absent, callers fall back to the legacy
// per-line quickAddPosItemFromProduct path — the fallback is TEMPORARY tech debt
// kept only until every deployment has applied 20260722130000.

export type PosAtomicItem = {
  id: string;
  product_id: string;
  quantity: number;
  unit_price_gross_cents: number;
  tax_rate_percent: number;
  line_gross_cents: number;
  description: string;
};

export type AddPosProductItemsResult =
  | {
      ok: true;
      checkId: string;
      createdItemIds: string[];
      items: PosAtomicItem[];
      /** Totals for ONLY the lines added by this request. */
      batchGrossTotalCents: number;
      batchTaxTotalCents: number;
      /** Authoritative totals for the WHOLE check after the insert. */
      checkGrossTotalCents: number;
      checkTaxTotalCents: number;
      /** Transitional aliases — resolve to the FULL check totals, never the
       *  batch. Prefer checkGrossTotalCents/checkTaxTotalCents in new code. */
      grossTotalCents: number;
      taxTotalCents: number;
      idempotentReplay: boolean;
    }
  | { ok: false; error: string; code: AtomicItemsErrorCode };

const OPERATIONAL_POS_ROLES = ["owner", "manager", "front_office", "accounting", "staff"];

export async function addPosProductItems(input: {
  check_id: string;
  items: { product_id: string; quantity: number }[];
  idempotency_key: string;
}): Promise<AddPosProductItemsResult> {
  const language = await getAppLanguage();
  const failWith = (code: AtomicItemsErrorCode): AddPosProductItemsResult => ({
    ok: false,
    code,
    error: atomicItemsMessage(language, code),
  });

  const parsed = addPosProductItemsSchema.safeParse(input);
  if (!parsed.success) return failWith(asAtomicItemsErrorCode(parsed.error.issues[0]?.message));

  const user = await requireUser();
  const membership = await getCurrentMembership(user.id);
  if (!membership) return failWith("permission_denied");
  if (!OPERATIONAL_POS_ROLES.includes(membership.role)) return failWith("permission_denied");

  const supabase = await createClient();
  // The client never supplies accounting values — forward only ids + quantities.
  const { data, error } = await (supabase as any).rpc("add_pos_product_items", {
    p_hotel_id: membership.hotel.id,
    p_check_id: parsed.data.check_id,
    p_items: parsed.data.items.map((item) => ({ product_id: item.product_id, quantity: item.quantity })),
    p_idempotency_key: parsed.data.idempotency_key,
  });
  if (error) return failWith(mapAtomicItemsError(error.message ?? ""));
  if (!data || typeof data !== "object") return failWith("failed");

  const result = data as Record<string, any>;
  revalidatePath("/bar-pos");
  if (result.check_id) revalidatePath(checkPath(String(result.check_id)));
  // The aliases resolve to the full CHECK totals (never the batch), matching the RPC.
  const checkGross = Number(result.check_gross_total_cents ?? result.gross_total_cents ?? 0);
  const checkTax = Number(result.check_tax_total_cents ?? result.tax_total_cents ?? 0);
  return {
    ok: true,
    checkId: String(result.check_id ?? parsed.data.check_id),
    createdItemIds: Array.isArray(result.created_item_ids) ? result.created_item_ids.map(String) : [],
    items: Array.isArray(result.items) ? (result.items as PosAtomicItem[]) : [],
    batchGrossTotalCents: Number(result.batch_gross_total_cents ?? 0),
    batchTaxTotalCents: Number(result.batch_tax_total_cents ?? 0),
    checkGrossTotalCents: checkGross,
    checkTaxTotalCents: checkTax,
    grossTotalCents: checkGross,
    taxTotalCents: checkTax,
    idempotentReplay: result.idempotent_replay === true,
  };
}

// ---- Atomic COMPLETE-BASKET posting (capability-gated) ----------------------
// One transactional RPC (save_pos_basket) that commits an ENTIRE basket to an
// OPEN check — catalog product lines, authorized manual/custom-price lines, item
// notes and a single order-level check note — all-or-nothing. Catalog accounting
// is server-derived (client sends id + quantity); manual lines are OWNER/MANAGER
// only and take tax ONLY from a same-hotel active tax_rate_id, never a client %.
// Order-level notes attach to pos_checks.notes; item notes to a real
// pos_check_items.notes column — never as zero-priced sale lines. Idempotency
// (operation_type = 'save_pos_basket') is bound to the NORMALIZED basket intent.
// There is NO automatic legacy fallback: when the capability is reported ready
// but the RPC is missing/stale the error surfaces unchanged (atomic_unavailable).

export type PosBasketItem = {
  id: string;
  product_id: string | null;
  quantity: number;
  unit_price_gross_cents: number;
  tax_rate_percent: number;
  line_gross_cents: number;
  description: string;
  notes: string | null;
};

export type SavePosBasketResult =
  | {
      ok: true;
      checkId: string;
      createdItemIds: string[];
      items: PosBasketItem[];
      /** The order-level check note after this save (pos_checks.notes), or null. */
      checkNote: string | null;
      /** Totals for ONLY the lines added by this request. */
      batchGrossTotalCents: number;
      batchTaxTotalCents: number;
      /** Authoritative totals for the WHOLE check after the insert. */
      checkGrossTotalCents: number;
      checkTaxTotalCents: number;
      /** Transitional aliases — resolve to the FULL check totals, never the batch. */
      grossTotalCents: number;
      taxTotalCents: number;
      idempotentReplay: boolean;
    }
  | { ok: false; error: string; code: BasketErrorCode };

export async function savePosBasket(input: {
  check_id: string;
  lines: SavePosBasketLine[];
  idempotency_key: string;
}): Promise<SavePosBasketResult> {
  const language = await getAppLanguage();
  const failWith = (code: BasketErrorCode): SavePosBasketResult => ({
    ok: false,
    code,
    error: basketMessage(language, code),
  });

  const parsed = savePosBasketSchema.safeParse(input);
  if (!parsed.success) return failWith(asBasketErrorCode(parsed.error.issues[0]?.message));

  const user = await requireUser();
  const membership = await getCurrentMembership(user.id);
  if (!membership) return failWith("permission_denied");
  // Operational POS role is the floor for ANY line. The manual-line owner/manager
  // restriction is enforced inside the RPC (it raises pos_manual_forbidden).
  if (!OPERATIONAL_POS_ROLES.includes(membership.role)) return failWith("permission_denied");

  // Forward the basket verbatim per kind — the RPC re-derives every accounting
  // value it does not trust the client with. A catalog_override sends ONLY an
  // overridden unit price (identity + routing stay server-derived); a manual line
  // sends its chosen revenue_code_id (tax/department come from that code).
  const lines = parsed.data.lines.map((line) => {
    if (line.kind === "catalog") {
      return { kind: "catalog", product_id: line.product_id, quantity: line.quantity, note: line.note ?? null };
    }
    if (line.kind === "catalog_override") {
      return {
        kind: "catalog_override",
        product_id: line.product_id,
        quantity: line.quantity,
        unit_price_gross_cents: line.unit_price_gross_cents,
        note: line.note ?? null,
      };
    }
    if (line.kind === "manual") {
      return {
        kind: "manual",
        description: line.description,
        quantity: line.quantity,
        unit_price_gross_cents: line.unit_price_gross_cents,
        revenue_code_id: line.revenue_code_id,
        note: line.note ?? null,
      };
    }
    return { kind: "note", description: line.description };
  });

  const supabase = await createClient();
  const { data, error } = await (supabase as any).rpc("save_pos_basket", {
    p_hotel_id: membership.hotel.id,
    p_check_id: parsed.data.check_id,
    p_lines: lines,
    p_idempotency_key: parsed.data.idempotency_key,
  });
  if (error) return failWith(mapBasketError(error.message ?? ""));
  if (!data || typeof data !== "object") return failWith("failed");

  const result = data as Record<string, any>;
  revalidatePath("/bar-pos");
  if (result.check_id) revalidatePath(checkPath(String(result.check_id)));
  const checkGross = Number(result.check_gross_total_cents ?? result.gross_total_cents ?? 0);
  const checkTax = Number(result.check_tax_total_cents ?? result.tax_total_cents ?? 0);
  return {
    ok: true,
    checkId: String(result.check_id ?? parsed.data.check_id),
    createdItemIds: Array.isArray(result.created_item_ids) ? result.created_item_ids.map(String) : [],
    items: Array.isArray(result.items) ? (result.items as PosBasketItem[]) : [],
    checkNote: result.check_note == null ? null : String(result.check_note),
    batchGrossTotalCents: Number(result.batch_gross_total_cents ?? 0),
    batchTaxTotalCents: Number(result.batch_tax_total_cents ?? 0),
    checkGrossTotalCents: checkGross,
    checkTaxTotalCents: checkTax,
    grossTotalCents: checkGross,
    taxTotalCents: checkTax,
    idempotentReplay: result.idempotent_replay === true,
  };
}

export async function quickUpdatePosItemQuantity(input: { check_id: string; item_id: string; quantity: number }): Promise<PosQuickResult> {
  const parsed = updatePosItemQuantitySchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid quantity." };
  const ctx = await quickContext(parsed.data.check_id);
  if (!ctx.ok) return ctx;
  const { data: item, error: itemError } = await (ctx.supabase.from("pos_check_items" as never) as any)
    .select("unit_price_gross_cents")
    .eq("id", parsed.data.item_id)
    .eq("check_id", parsed.data.check_id)
    .eq("hotel_id", ctx.hotelId)
    .maybeSingle();
  if (itemError) return { ok: false, error: toSafeErrorMessage(new Error(itemError.message ?? "")) };
  if (!item) return { ok: false, error: "Item not found." };
  const { error } = await (ctx.supabase.from("pos_check_items" as never) as any)
    .update({
      quantity: parsed.data.quantity,
      line_gross_cents: Math.round(Number(item.unit_price_gross_cents) * parsed.data.quantity),
    })
    .eq("id", parsed.data.item_id)
    .eq("hotel_id", ctx.hotelId);
  if (error) return { ok: false, error: describeDbError(error, "Could not update item.") };
  return { ok: true, items: await quickListItems(ctx.supabase, ctx.hotelId, parsed.data.check_id) };
}

export async function quickRemovePosItem(input: { check_id: string; item_id: string }): Promise<PosQuickResult> {
  const checkParsed = posCheckIdSchema.safeParse({ check_id: input.check_id });
  const itemParsed = posItemIdSchema.safeParse({ item_id: input.item_id });
  if (!checkParsed.success || !itemParsed.success) return { ok: false, error: "Invalid item." };
  const ctx = await quickContext(checkParsed.data.check_id);
  if (!ctx.ok) return ctx;
  const { error } = await (ctx.supabase.from("pos_check_items" as never) as any)
    .delete()
    .eq("id", itemParsed.data.item_id)
    .eq("check_id", checkParsed.data.check_id)
    .eq("hotel_id", ctx.hotelId);
  if (error) return { ok: false, error: describeDbError(error, "Could not remove item.") };
  return { ok: true, items: await quickListItems(ctx.supabase, ctx.hotelId, checkParsed.data.check_id) };
}

// ---- Shared settle core ----------------------------------------------------
// Used by the (redirecting) form action and the JSON quick action of the bar
// terminal, so the money-critical claim + folio posting logic exists ONCE.

type SettleCoreResult = { ok: true; reservationId: string | null } | { ok: false; error: string };

async function settlePosCheckCore(
  supabase: any,
  hotel: { id: string; timezone: string },
  check: { id: string; reservation_id: string | null },
  method: "room" | "cash" | "card",
  requestedReservationId: string | null,
): Promise<SettleCoreResult> {
  const { data: items, error: itemsError } = await (supabase.from("pos_check_items" as never) as any)
    .select("product_id, revenue_code_id, department_id, description, quantity, unit_price_gross_cents, tax_rate_percent, line_gross_cents")
    .eq("check_id", check.id)
    .eq("hotel_id", hotel.id);
  if (itemsError) return { ok: false, error: toSafeErrorMessage(new Error(itemsError.message ?? "")) };
  const lines = (items ?? []) as any[];
  if (lines.length === 0) return { ok: false, error: "Add at least one item before settling." };

  const reservationId = method === "room" ? (requestedReservationId ?? check.reservation_id) : check.reservation_id;

  if (method === "room") {
    if (!reservationId) return { ok: false, error: "Link a reservation to charge the room." };
    // Atomic claim + folio posting inside ONE SECURITY DEFINER RPC. It reads the
    // FROZEN pos_check_items server-side (no client-supplied amounts), checks the
    // role/hotel/folio-lock, and either posts all lines or rolls back entirely —
    // the check can never be left "settled" with no matching folio charge.
    const { error } = await (supabase as any).rpc("settle_pos_check_room_charge", {
      p_hotel_id: hotel.id,
      p_check_id: check.id,
      p_reservation_id: reservationId,
    });
    if (error) return { ok: false, error: toSafeErrorMessage(new Error(error.message ?? "")) };
    return { ok: true, reservationId };
  }

  // Non-room settlement (cash/card at the terminal): just claim the check; no
  // folio movement. The .eq("status","open") guard makes a double-submit a no-op.
  const { data: claimed, error: settleError } = await (supabase.from("pos_checks" as never) as any)
    .update({ status: "settled", settlement_method: method, settled_at: new Date().toISOString(), reservation_id: reservationId })
    .eq("id", check.id)
    .eq("hotel_id", hotel.id)
    .eq("status", "open")
    .select("id");
  if (settleError) return { ok: false, error: toSafeErrorMessage(new Error(settleError.message ?? "")) };
  if (!claimed?.length) return { ok: false, error: "This check is already closed." };

  return { ok: true, reservationId: reservationId ?? null };
}

// ---- Bar terminal quick actions (JSON) -------------------------------------

export type PosQuickCheckResult = { ok: true; checkId: string } | { ok: false; error: string };

/**
 * Open a check from the bar terminal. When no outlet is passed, the first
 * active outlet is used; a hotel without any outlet gets a default "BAR"
 * outlet provisioned so the terminal works out of the box.
 */
export async function quickOpenPosCheck(input: {
  outlet_id?: string | null;
  table_label?: string | null;
  reservation_id?: string | null;
}): Promise<PosQuickCheckResult> {
  const user = await requireUser();
  const hotel = await getCurrentHotel(user.id);
  if (!hotel) return { ok: false, error: "Create a hotel first." };
  const supabase = await createClient();

  let outletId = input.outlet_id || null;
  if (!outletId) {
    const { data: outlet } = await (supabase.from("pos_outlets" as never) as any)
      .select("id")
      .eq("hotel_id", hotel.id)
      .eq("active", true)
      .order("code")
      .limit(1)
      .maybeSingle();
    outletId = outlet?.id ?? null;
  }
  if (!outletId) {
    const { data: created, error: outletError } = await (supabase.from("pos_outlets" as never) as any)
      .insert({ hotel_id: hotel.id, code: "BAR", name: "Bar", active: true })
      .select("id")
      .single();
    if (outletError || !created) return { ok: false, error: describeDbError(outletError ?? { message: "No outlet." }, "Could not create the bar outlet.") };
    outletId = created.id;
  }

  const parsed = openPosCheckSchema.safeParse({
    outlet_id: outletId,
    reservation_id: input.reservation_id ?? "",
    table_label: input.table_label ?? "",
  });
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid check." };
  const { data, error } = await (supabase.from("pos_checks" as never) as any)
    .insert({ ...parsed.data, hotel_id: hotel.id })
    .select("id")
    .single();
  if (error || !data) return { ok: false, error: describeDbError(error ?? { message: "Could not open check." }, "Could not open check.") };
  revalidatePos(data.id);
  return { ok: true, checkId: data.id };
}

export type PosQuickSettleResult = { ok: true; reservationId: string | null } | { ok: false; error: string };

export async function quickSettlePosCheck(input: {
  check_id: string;
  method: "room" | "cash" | "card";
  reservation_id?: string | null;
}): Promise<PosQuickSettleResult> {
  const parsed = settlePosCheckSchema.safeParse({
    check_id: input.check_id,
    method: input.method,
    reservation_id: input.reservation_id ?? "",
  });
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid settlement." };
  const ctx = await quickContext(parsed.data.check_id);
  if (!ctx.ok) return ctx;
  const result = await settlePosCheckCore(
    ctx.supabase,
    { id: ctx.hotelId, timezone: ctx.timezone },
    { id: parsed.data.check_id, reservation_id: ctx.checkReservationId },
    parsed.data.method,
    parsed.data.reservation_id,
  );
  if (result.ok) revalidatePos(parsed.data.check_id);
  return result;
}

/**
 * Bar terminal "Menü Senkronize Et": backfill any missing default catalog rows
 * (bar menu products, outlets, floor tables) via the shared idempotent seeder.
 * Existing rows are never modified.
 */
export async function quickSyncBarMenu(): Promise<{ ok: true } | { ok: false; error: string }> {
  const user = await requireUser();
  const hotel = await getCurrentHotel(user.id);
  if (!hotel) return { ok: false, error: "Create a hotel first." };
  const supabase = await createClient();
  await seedHotelDefaults(supabase, hotel.id, hotel.currency, hotel.country);
  revalidatePath("/bar-pos");
  revalidatePath(listPath);
  return { ok: true };
}

/** Move an open check to another table (bar terminal "Masayı Taşı"). */
export async function quickMovePosCheck(input: { check_id: string; table_label: string }): Promise<PosQuickResult> {
  const parsed = posCheckIdSchema.safeParse({ check_id: input.check_id });
  const label = String(input.table_label ?? "").trim().slice(0, 120);
  if (!parsed.success || !label) return { ok: false, error: "Invalid table." };
  const ctx = await quickContext(parsed.data.check_id);
  if (!ctx.ok) return ctx;
  const { error } = await (ctx.supabase.from("pos_checks" as never) as any)
    .update({ table_label: label })
    .eq("id", parsed.data.check_id)
    .eq("hotel_id", ctx.hotelId)
    .eq("status", "open");
  if (error) return { ok: false, error: describeDbError(error, "Could not move the check.") };
  revalidatePos(parsed.data.check_id);
  return { ok: true, items: await quickListItems(ctx.supabase, ctx.hotelId, parsed.data.check_id) };
}

export async function quickVoidPosCheck(input: { check_id: string }): Promise<PosQuickResult> {
  const parsed = posCheckIdSchema.safeParse({ check_id: input.check_id });
  if (!parsed.success) return { ok: false, error: "Invalid check." };
  const ctx = await quickContext(parsed.data.check_id);
  if (!ctx.ok) return ctx;
  const { error } = await (ctx.supabase.from("pos_checks" as never) as any)
    .update({ status: "void" })
    .eq("id", parsed.data.check_id)
    .eq("hotel_id", ctx.hotelId)
    .eq("status", "open");
  if (error) return { ok: false, error: describeDbError(error, "Could not void the check.") };
  revalidatePos(parsed.data.check_id);
  return { ok: true, items: [] };
}

async function currentHotel(errorPath = listPath) {
  const user = await requireUser();
  const hotel = await getCurrentHotel(user.id);
  if (!hotel) actionError(errorPath, "Create a hotel first.");
  return hotel;
}

// POS outlet definitions are administrative master data — only owner/manager may
// write them. Enforced server-side in every mutation, not merely by hiding the
// Settings UI. RLS on pos_outlets is the hard backstop (owner/manager only).
async function requireOutletManager() {
  const user = await requireUser();
  const membership = await getCurrentMembership(user.id);
  if (!membership) actionError(outletSettingsPath, "Create a hotel first.");
  if (!["owner", "manager"].includes(membership.role)) actionError(outletSettingsPath, appErrorMessage("role_not_allowed"));
  return membership.hotel;
}

function revalidatePos(checkId?: string) {
  revalidatePath(listPath);
  revalidatePath("/bar-pos");
  if (checkId) revalidatePath(checkPath(checkId));
  revalidatePath("/reservations");
}

// Outlet definitions render in Settings and are read by the bar terminal.
function revalidatePosDefinitions() {
  revalidatePath("/settings");
  revalidatePath("/bar-pos");
}

function f(formData: FormData, key: string) {
  return formString(formData, key);
}

// ---- Outlets -------------------------------------------------------------

export async function createPosOutletAction(formData: FormData) {
  const hotel = await requireOutletManager();
  const parsed = posOutletSchema.safeParse({
    hotel_id: hotel.id,
    code: f(formData, "code"),
    name: f(formData, "name"),
    default_department_id: f(formData, "default_department_id"),
    default_revenue_code_id: f(formData, "default_revenue_code_id"),
    active: formData.get("active") ?? false,
  });
  if (!parsed.success) actionError(outletSettingsPath, parsed.error.issues[0]?.message ?? "Invalid outlet.");
  const supabase = await createClient();
  const { error } = await (supabase.from("pos_outlets" as never) as any).insert(parsed.data);
  if (error) actionError(outletSettingsPath, describeDbError(error, "Could not add outlet."));
  revalidatePosDefinitions();
  redirect(outletSettingsPath);
}

export async function updatePosOutletAction(formData: FormData) {
  const hotel = await requireOutletManager();
  const parsed = updatePosOutletSchema.safeParse({
    id: f(formData, "id"),
    hotel_id: hotel.id,
    code: f(formData, "code"),
    name: f(formData, "name"),
    default_department_id: f(formData, "default_department_id"),
    default_revenue_code_id: f(formData, "default_revenue_code_id"),
    active: formData.get("active") ?? false,
  });
  if (!parsed.success) actionError(outletSettingsPath, parsed.error.issues[0]?.message ?? "Invalid outlet.");
  const { id, ...data } = parsed.data;
  const supabase = await createClient();
  const { error } = await (supabase.from("pos_outlets" as never) as any).update(data).eq("id", id).eq("hotel_id", hotel.id);
  if (error) actionError(outletSettingsPath, describeDbError(error, "Could not update outlet."));
  revalidatePosDefinitions();
  redirect(outletSettingsPath);
}

export async function deletePosOutletAction(formData: FormData) {
  const hotel = await requireOutletManager();
  const id = f(formData, "id");
  const supabase = await createClient();
  const { error } = await (supabase.from("pos_outlets" as never) as any).delete().eq("id", id).eq("hotel_id", hotel.id);
  if (error) {
    const { error: deactivateError } = await (supabase.from("pos_outlets" as never) as any).update({ active: false }).eq("id", id).eq("hotel_id", hotel.id);
    if (deactivateError) actionError(outletSettingsPath, describeDbError(deactivateError, "Could not remove outlet."));
  }
  revalidatePosDefinitions();
  redirect(outletSettingsPath);
}

// ---- Checks --------------------------------------------------------------

async function loadOpenCheck(hotelId: string, checkId: string, errorPath: string) {
  const supabase = await createClient();
  const { data, error } = await (supabase.from("pos_checks" as never) as any)
    .select("id, status, reservation_id")
    .eq("id", checkId)
    .eq("hotel_id", hotelId)
    .maybeSingle();
  if (error) actionError(errorPath, error.message);
  if (!data) actionError(errorPath, "Check not found.");
  if (data.status !== "open") actionError(errorPath, "This check is already closed.");
  return data as { id: string; status: string; reservation_id: string | null };
}

export async function openPosCheckAction(formData: FormData) {
  const hotel = await currentHotel();
  const parsed = openPosCheckSchema.safeParse({
    outlet_id: f(formData, "outlet_id"),
    reservation_id: f(formData, "reservation_id"),
    table_label: f(formData, "table_label"),
  });
  if (!parsed.success) actionError(listPath, parsed.error.issues[0]?.message ?? "Invalid check.");
  const supabase = await createClient();
  const { data, error } = await (supabase.from("pos_checks" as never) as any)
    .insert({ ...parsed.data, hotel_id: hotel.id })
    .select("id")
    .single();
  if (error || !data) actionError(listPath, describeDbError(error ?? { message: "Could not open check." }, "Could not open check."));
  revalidatePos(data.id);
  redirect(checkPath(data.id));
}

export async function addPosItemFromProductAction(formData: FormData) {
  const hotel = await currentHotel();
  const checkId = f(formData, "check_id");
  const path = checkId ? checkPath(checkId) : listPath;
  const parsed = addPosItemFromProductSchema.safeParse({
    check_id: checkId,
    product_id: f(formData, "product_id"),
    quantity: f(formData, "quantity") || "1",
  });
  if (!parsed.success) actionError(path, parsed.error.issues[0]?.message ?? "Invalid item.");
  await loadOpenCheck(hotel.id, parsed.data.check_id, path);
  const supabase = await createClient();
  const { data: product, error: productError } = await (supabase.from("products") as any)
    .select("name, code, unit_price_gross_cents, price_gross_cents, department_id, revenue_code_id, revenue_codes(department_id, tax_rates(rate_percent))")
    .eq("id", parsed.data.product_id)
    .eq("hotel_id", hotel.id)
    .maybeSingle();
  if (productError) actionError(path, productError.message);
  if (!product) actionError(path, "Product not found.");
  const revenueCode = product.revenue_codes as { department_id?: string | null; tax_rates?: { rate_percent?: number | null } | null } | null;
  const unitGross = Number(product.price_gross_cents ?? product.unit_price_gross_cents ?? 0);
  const quantity = parsed.data.quantity;
  const taxRate = Number(revenueCode?.tax_rates?.rate_percent ?? 0);
  const { error } = await (supabase.from("pos_check_items" as never) as any).insert({
    hotel_id: hotel.id,
    check_id: parsed.data.check_id,
    product_id: parsed.data.product_id,
    revenue_code_id: product.revenue_code_id ?? null,
    department_id: product.department_id ?? revenueCode?.department_id ?? null,
    description: [product.code, product.name].filter(Boolean).join(" · ") || product.name,
    quantity,
    unit_price_gross_cents: unitGross,
    tax_rate_percent: taxRate,
    line_gross_cents: Math.round(unitGross * quantity),
  });
  if (error) actionError(path, describeDbError(error, "Could not add item."));
  revalidatePos(parsed.data.check_id);
  redirect(path);
}

export async function addPosItemManualAction(formData: FormData) {
  const hotel = await currentHotel();
  const checkId = f(formData, "check_id");
  const path = checkId ? checkPath(checkId) : listPath;
  const parsed = addPosItemManualSchema.safeParse({
    check_id: checkId,
    description: f(formData, "description"),
    quantity: f(formData, "quantity") || "1",
    unit_price: f(formData, "unit_price"),
    tax_rate_percent: f(formData, "tax_rate_percent") || "0",
  });
  if (!parsed.success) actionError(path, parsed.error.issues[0]?.message ?? "Invalid item.");
  await loadOpenCheck(hotel.id, parsed.data.check_id, path);
  const supabase = await createClient();
  const { error } = await (supabase.from("pos_check_items" as never) as any).insert({
    hotel_id: hotel.id,
    check_id: parsed.data.check_id,
    description: parsed.data.description,
    quantity: parsed.data.quantity,
    unit_price_gross_cents: parsed.data.unit_price_gross_cents,
    tax_rate_percent: parsed.data.tax_rate_percent,
    line_gross_cents: Math.round(parsed.data.unit_price_gross_cents * parsed.data.quantity),
  });
  if (error) actionError(path, describeDbError(error, "Could not add item."));
  revalidatePos(parsed.data.check_id);
  redirect(path);
}

export async function updatePosItemQuantityAction(formData: FormData) {
  const hotel = await currentHotel();
  const checkId = f(formData, "check_id");
  const path = checkId ? checkPath(checkId) : listPath;
  const parsed = updatePosItemQuantitySchema.safeParse({
    check_id: checkId,
    item_id: f(formData, "item_id"),
    quantity: f(formData, "quantity"),
  });
  if (!parsed.success) actionError(path, parsed.error.issues[0]?.message ?? "Invalid quantity.");
  await loadOpenCheck(hotel.id, parsed.data.check_id, path);
  const supabase = await createClient();
  const { data: item, error: itemError } = await (supabase.from("pos_check_items" as never) as any)
    .select("unit_price_gross_cents")
    .eq("id", parsed.data.item_id)
    .eq("check_id", parsed.data.check_id)
    .eq("hotel_id", hotel.id)
    .maybeSingle();
  if (itemError) actionError(path, itemError.message);
  if (!item) actionError(path, "Item not found.");
  const { error } = await (supabase.from("pos_check_items" as never) as any)
    .update({
      quantity: parsed.data.quantity,
      line_gross_cents: Math.round(Number(item.unit_price_gross_cents) * parsed.data.quantity),
    })
    .eq("id", parsed.data.item_id)
    .eq("hotel_id", hotel.id);
  if (error) actionError(path, describeDbError(error, "Could not update item."));
  revalidatePos(parsed.data.check_id);
  redirect(path);
}

export async function removePosItemAction(formData: FormData) {
  const hotel = await currentHotel();
  const checkId = f(formData, "check_id");
  const parsed = posItemIdSchema.safeParse({ item_id: f(formData, "item_id") });
  const path = checkPath(checkId);
  if (!parsed.success) actionError(path, "Invalid item.");
  await loadOpenCheck(hotel.id, checkId, path);
  const supabase = await createClient();
  const { error } = await (supabase.from("pos_check_items" as never) as any).delete().eq("id", parsed.data.item_id).eq("hotel_id", hotel.id);
  if (error) actionError(path, describeDbError(error, "Could not remove item."));
  revalidatePos(checkId);
  redirect(path);
}

export async function voidPosCheckAction(formData: FormData) {
  const hotel = await currentHotel();
  const parsed = posCheckIdSchema.safeParse({ check_id: f(formData, "check_id") });
  if (!parsed.success) actionError(listPath, "Invalid check.");
  const path = checkPath(parsed.data.check_id);
  await loadOpenCheck(hotel.id, parsed.data.check_id, path);
  const supabase = await createClient();
  const { error } = await (supabase.from("pos_checks" as never) as any).update({ status: "void" }).eq("id", parsed.data.check_id).eq("hotel_id", hotel.id);
  if (error) actionError(path, error.message);
  revalidatePos(parsed.data.check_id);
  redirect(listPath);
}

export async function settlePosCheckAction(formData: FormData) {
  const hotel = await currentHotel();
  const checkId = f(formData, "check_id");
  const path = checkId ? checkPath(checkId) : listPath;
  const parsed = settlePosCheckSchema.safeParse({
    check_id: checkId,
    method: f(formData, "method"),
    reservation_id: f(formData, "reservation_id"),
  });
  if (!parsed.success) actionError(path, parsed.error.issues[0]?.message ?? "Invalid settlement.");
  const check = await loadOpenCheck(hotel.id, parsed.data.check_id, path);
  const supabase = await createClient();
  const result = await settlePosCheckCore(
    supabase,
    { id: hotel.id, timezone: hotel.timezone },
    { id: parsed.data.check_id, reservation_id: check.reservation_id },
    parsed.data.method,
    parsed.data.reservation_id,
  );
  if (!result.ok) actionError(path, result.error);

  revalidatePos(parsed.data.check_id);
  redirect(parsed.data.method === "room" && result.reservationId ? `/reservations?selected=${result.reservationId}&tab=folio` : listPath);
}
