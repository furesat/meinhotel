/* eslint-disable @typescript-eslint/no-explicit-any */
"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getCurrentHotel, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { hotelToday } from "@/lib/front-office/metrics";
import { normalizeHex, POS_THEME_PRESETS, POS_THEME_VERSION, type PosThemePresetId } from "@/lib/pos/theme";
import type { BarPosFloorElementStyle, BarPosFloorLayout, BarPosTableArea, BarPosTableShape, BarPosZoneTone } from "@/lib/pos/bar-types";
import { posLineGross } from "@/lib/pos/totals";
import {
  addPosItemFromProductSchema,
  addPosItemManualSchema,
  openPosCheckSchema,
  posCheckIdSchema,
  posItemIdSchema,
  posOutletSchema,
  settlePosCheckSchema,
  updatePosItemQuantitySchema,
  updatePosOutletSchema,
} from "@/lib/validations/pos";
import { actionError, describeDbError, formString } from "@/server/actions/helpers";
import { seedHotelDefaults } from "@/server/seed-hotel-defaults";

const listPath = "/pos";
const checkPath = (id: string) => `/pos/checks/${id}`;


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
  if (error) return { ok: false as const, error: error.message };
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
  if (error) return { ok: false as const, error: error.message };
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
  if (error) return { ok: false, error: error.message };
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
  if (productError) return { ok: false, error: productError.message };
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
  if (itemError) return { ok: false, error: itemError.message };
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
  if (itemsError) return { ok: false, error: itemsError.message };
  const lines = (items ?? []) as any[];
  if (lines.length === 0) return { ok: false, error: "Add at least one item before settling." };

  const reservationId = method === "room" ? (requestedReservationId ?? check.reservation_id) : check.reservation_id;
  if (method === "room") {
    if (!reservationId) return { ok: false, error: "Link a reservation to charge the room." };
    const { data: reservation } = await supabase
      .from("reservations")
      .select("id, folio_locked")
      .eq("id", reservationId)
      .eq("hotel_id", hotel.id)
      .maybeSingle();
    if (!reservation) return { ok: false, error: "Reservation not found." };
    if ((reservation as { folio_locked?: boolean }).folio_locked) return { ok: false, error: "The guest folio is locked." };
  }

  // Atomically claim the check (open -> settled) BEFORE posting any folio
  // charges. The .eq("status","open") guard means a concurrent double-submit
  // can only succeed once; the loser updates zero rows and bails out, so the
  // guest folio is never double-charged.
  const { data: claimed, error: settleError } = await (supabase.from("pos_checks" as never) as any)
    .update({ status: "settled", settlement_method: method, settled_at: new Date().toISOString(), reservation_id: reservationId })
    .eq("id", check.id)
    .eq("hotel_id", hotel.id)
    .eq("status", "open")
    .select("id");
  if (settleError) return { ok: false, error: settleError.message };
  if (!claimed?.length) return { ok: false, error: "This check is already closed." };

  if (method === "room") {
    const postingDate = hotelToday(hotel.timezone);
    const entries = lines
      .map((line) => ({
        hotel_id: hotel.id,
        reservation_id: reservationId,
        entry_type: "charge",
        source: "pos",
        external_ref: check.id,
        product_id: line.product_id ?? null,
        revenue_code_id: line.revenue_code_id ?? null,
        department_id: line.department_id ?? null,
        description: line.description,
        quantity: line.quantity,
        unit_price_gross_cents: line.unit_price_gross_cents,
        amount_cents: Math.round(line.line_gross_cents ?? posLineGross(line)),
        tax_rate_percent: line.tax_rate_percent ?? 0,
        posting_date: postingDate,
        target_window: "main",
      }))
      .filter((entry) => entry.amount_cents !== 0);
    const revert = () =>
      (supabase.from("pos_checks" as never) as any)
        .update({ status: "open", settlement_method: null, settled_at: null })
        .eq("id", check.id)
        .eq("hotel_id", hotel.id);
    if (entries.length === 0) {
      // Nothing chargeable — undo the claim so the check can be handled again.
      await revert();
      return { ok: false, error: "Nothing to charge (all lines are zero)." };
    }
    const { error } = await (supabase.from("folio_entries" as never) as any).insert(entries);
    if (error) {
      // Posting failed after the claim — revert so the check is not stuck as
      // "settled" with no matching folio charge.
      await revert();
      return { ok: false, error: describeDbError(error, "Could not post to the folio.") };
    }
  }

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

function revalidatePos(checkId?: string) {
  revalidatePath(listPath);
  revalidatePath("/bar-pos");
  if (checkId) revalidatePath(checkPath(checkId));
  revalidatePath("/reservations");
}

function f(formData: FormData, key: string) {
  return formString(formData, key);
}

// ---- Outlets -------------------------------------------------------------

export async function createPosOutletAction(formData: FormData) {
  const hotel = await currentHotel();
  const parsed = posOutletSchema.safeParse({
    hotel_id: hotel.id,
    code: f(formData, "code"),
    name: f(formData, "name"),
    default_department_id: f(formData, "default_department_id"),
    default_revenue_code_id: f(formData, "default_revenue_code_id"),
    active: formData.get("active") ?? false,
  });
  if (!parsed.success) actionError(listPath, parsed.error.issues[0]?.message ?? "Invalid outlet.");
  const supabase = await createClient();
  const { error } = await (supabase.from("pos_outlets" as never) as any).insert(parsed.data);
  if (error) actionError(listPath, describeDbError(error, "Could not add outlet."));
  revalidatePos();
  redirect(listPath);
}

export async function updatePosOutletAction(formData: FormData) {
  const hotel = await currentHotel();
  const parsed = updatePosOutletSchema.safeParse({
    id: f(formData, "id"),
    hotel_id: hotel.id,
    code: f(formData, "code"),
    name: f(formData, "name"),
    default_department_id: f(formData, "default_department_id"),
    default_revenue_code_id: f(formData, "default_revenue_code_id"),
    active: formData.get("active") ?? false,
  });
  if (!parsed.success) actionError(listPath, parsed.error.issues[0]?.message ?? "Invalid outlet.");
  const { id, ...data } = parsed.data;
  const supabase = await createClient();
  const { error } = await (supabase.from("pos_outlets" as never) as any).update(data).eq("id", id).eq("hotel_id", hotel.id);
  if (error) actionError(listPath, describeDbError(error, "Could not update outlet."));
  revalidatePos();
  redirect(listPath);
}

export async function deletePosOutletAction(formData: FormData) {
  const hotel = await currentHotel();
  const id = f(formData, "id");
  const supabase = await createClient();
  const { error } = await (supabase.from("pos_outlets" as never) as any).delete().eq("id", id).eq("hotel_id", hotel.id);
  if (error) {
    const { error: deactivateError } = await (supabase.from("pos_outlets" as never) as any).update({ active: false }).eq("id", id).eq("hotel_id", hotel.id);
    if (deactivateError) actionError(listPath, describeDbError(deactivateError, "Could not remove outlet."));
  }
  revalidatePos();
  redirect(listPath);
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
