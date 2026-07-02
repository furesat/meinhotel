/* eslint-disable @typescript-eslint/no-explicit-any */
"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getCurrentHotel, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { hotelToday } from "@/lib/front-office/metrics";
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

const listPath = "/pos";
const checkPath = (id: string) => `/pos/checks/${id}`;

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

export type PosQuickOpenResult =
  | { ok: true; checkId: string; items: PosQuickItem[] }
  | { ok: false; error: string };

export type PosQuickCloseResult =
  | { ok: true }
  | { ok: false; error: string };

async function quickHotelContext(): Promise<{ ok: true; hotel: any; supabase: any } | { ok: false; error: string }> {
  const user = await requireUser();
  const hotel = await getCurrentHotel(user.id);
  if (!hotel) return { ok: false, error: "Create a hotel first." };
  const supabase = await createClient();
  return { ok: true, hotel, supabase };
}

const QUICK_ITEM_COLUMNS = "id, product_id, description, quantity, unit_price_gross_cents, tax_rate_percent, line_gross_cents, created_at";

async function quickContext(checkId: string): Promise<{ ok: true; hotelId: string; supabase: any } | { ok: false; error: string }> {
  const user = await requireUser();
  const hotel = await getCurrentHotel(user.id);
  if (!hotel) return { ok: false, error: "Create a hotel first." };
  const supabase = await createClient();
  const { data, error } = await (supabase.from("pos_checks" as never) as any)
    .select("id, status")
    .eq("id", checkId)
    .eq("hotel_id", hotel.id)
    .maybeSingle();
  if (error) return { ok: false, error: error.message };
  if (!data) return { ok: false, error: "Check not found." };
  if (data.status !== "open") return { ok: false, error: "This check is already closed." };
  return { ok: true, hotelId: hotel.id, supabase };
}

async function quickListItems(supabase: any, hotelId: string, checkId: string): Promise<PosQuickItem[]> {
  const { data } = await (supabase.from("pos_check_items" as never) as any)
    .select(QUICK_ITEM_COLUMNS)
    .eq("check_id", checkId)
    .eq("hotel_id", hotelId)
    .order("created_at");
  return (data ?? []) as PosQuickItem[];
}

export async function quickOpenPosCheck(input: { outlet_id: string; reservation_id?: string | null; table_label?: string | null }): Promise<PosQuickOpenResult> {
  const ctx = await quickHotelContext();
  if (!ctx.ok) return ctx;
  const parsed = openPosCheckSchema.safeParse({
    outlet_id: input.outlet_id,
    reservation_id: input.reservation_id ?? "",
    table_label: input.table_label ?? "Bar POS",
  });
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid check." };
  const { data, error } = await (ctx.supabase.from("pos_checks" as never) as any)
    .insert({ ...parsed.data, hotel_id: ctx.hotel.id })
    .select("id")
    .single();
  if (error || !data) return { ok: false, error: describeDbError(error ?? { message: "Could not open check." }, "Could not open check.") };
  revalidatePos(data.id);
  return { ok: true, checkId: data.id, items: [] };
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

export async function quickVoidPosCheck(input: { check_id: string }): Promise<PosQuickCloseResult> {
  const parsed = posCheckIdSchema.safeParse({ check_id: input.check_id });
  if (!parsed.success) return { ok: false, error: "Invalid check." };
  const ctx = await quickContext(parsed.data.check_id);
  if (!ctx.ok) return ctx;
  const { error } = await (ctx.supabase.from("pos_checks" as never) as any)
    .update({ status: "void" })
    .eq("id", parsed.data.check_id)
    .eq("hotel_id", ctx.hotelId)
    .eq("status", "open");
  if (error) return { ok: false, error: error.message };
  revalidatePos(parsed.data.check_id);
  return { ok: true };
}

export async function quickSettlePosCheck(input: { check_id: string; method: "room" | "cash" | "card"; reservation_id?: string | null }): Promise<PosQuickCloseResult> {
  const parsed = settlePosCheckSchema.safeParse({
    check_id: input.check_id,
    method: input.method,
    reservation_id: input.reservation_id ?? "",
  });
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid settlement." };
  const ctx = await quickHotelContext();
  if (!ctx.ok) return ctx;
  const { hotel, supabase } = ctx;
  const { data: check, error: checkError } = await (supabase.from("pos_checks" as never) as any)
    .select("id, status, reservation_id")
    .eq("id", parsed.data.check_id)
    .eq("hotel_id", hotel.id)
    .maybeSingle();
  if (checkError) return { ok: false, error: checkError.message };
  if (!check) return { ok: false, error: "Check not found." };
  if (check.status !== "open") return { ok: false, error: "This check is already closed." };

  const { data: items, error: itemsError } = await (supabase.from("pos_check_items" as never) as any)
    .select("product_id, revenue_code_id, department_id, description, quantity, unit_price_gross_cents, tax_rate_percent, line_gross_cents")
    .eq("check_id", parsed.data.check_id)
    .eq("hotel_id", hotel.id);
  if (itemsError) return { ok: false, error: itemsError.message };
  const lines = (items ?? []) as any[];
  if (lines.length === 0) return { ok: false, error: "Add at least one item before settling." };

  const reservationId = parsed.data.method === "room" ? (parsed.data.reservation_id ?? check.reservation_id) : check.reservation_id;
  if (parsed.data.method === "room") {
    if (!reservationId) return { ok: false, error: "Link a reservation to charge the room." };
    const { data: reservation, error: reservationError } = await supabase
      .from("reservations")
      .select("id, folio_locked")
      .eq("id", reservationId)
      .eq("hotel_id", hotel.id)
      .maybeSingle();
    if (reservationError) return { ok: false, error: reservationError.message };
    if (!reservation) return { ok: false, error: "Reservation not found." };
    if ((reservation as { folio_locked?: boolean }).folio_locked) return { ok: false, error: "The guest folio is locked." };
  }

  const { data: claimed, error: settleError } = await (supabase.from("pos_checks" as never) as any)
    .update({ status: "settled", settlement_method: parsed.data.method, settled_at: new Date().toISOString(), reservation_id: reservationId })
    .eq("id", parsed.data.check_id)
    .eq("hotel_id", hotel.id)
    .eq("status", "open")
    .select("id");
  if (settleError) return { ok: false, error: settleError.message };
  if (!claimed?.length) return { ok: false, error: "This check is already closed." };

  if (parsed.data.method === "room") {
    const postingDate = hotelToday(hotel.timezone);
    const entries = lines
      .map((line) => ({
        hotel_id: hotel.id,
        reservation_id: reservationId,
        entry_type: "charge",
        source: "pos",
        external_ref: parsed.data.check_id,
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
    if (entries.length === 0) {
      await (supabase.from("pos_checks" as never) as any).update({ status: "open", settlement_method: null, settled_at: null }).eq("id", parsed.data.check_id).eq("hotel_id", hotel.id);
      return { ok: false, error: "Nothing to charge (all lines are zero)." };
    }
    const { error } = await (supabase.from("folio_entries" as never) as any).insert(entries);
    if (error) {
      await (supabase.from("pos_checks" as never) as any).update({ status: "open", settlement_method: null, settled_at: null }).eq("id", parsed.data.check_id).eq("hotel_id", hotel.id);
      return { ok: false, error: describeDbError(error, "Could not post to the folio.") };
    }
  }

  revalidatePos(parsed.data.check_id);
  return { ok: true };
}

async function currentHotel(errorPath = listPath) {
  const user = await requireUser();
  const hotel = await getCurrentHotel(user.id);
  if (!hotel) actionError(errorPath, "Create a hotel first.");
  return hotel;
}

function revalidatePos(checkId?: string) {
  revalidatePath(listPath);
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
  const { data: items, error: itemsError } = await (supabase.from("pos_check_items" as never) as any)
    .select("product_id, revenue_code_id, department_id, description, quantity, unit_price_gross_cents, tax_rate_percent, line_gross_cents")
    .eq("check_id", parsed.data.check_id)
    .eq("hotel_id", hotel.id);
  if (itemsError) actionError(path, itemsError.message);
  const lines = (items ?? []) as any[];
  if (lines.length === 0) actionError(path, "Add at least one item before settling.");

  const reservationId = parsed.data.method === "room" ? (parsed.data.reservation_id ?? check.reservation_id) : check.reservation_id;
  if (parsed.data.method === "room") {
    if (!reservationId) actionError(path, "Link a reservation to charge the room.");
    const { data: reservation } = await supabase.from("reservations").select("id, folio_locked").eq("id", reservationId).eq("hotel_id", hotel.id).maybeSingle();
    if (!reservation) actionError(path, "Reservation not found.");
    if ((reservation as { folio_locked?: boolean }).folio_locked) actionError(path, "The guest folio is locked.");
  }

  // Atomically claim the check (open -> settled) BEFORE posting any folio
  // charges. The .eq("status","open") guard means a concurrent double-submit
  // can only succeed once; the loser updates zero rows and bails out, so the
  // guest folio is never double-charged.
  const { data: claimed, error: settleError } = await (supabase.from("pos_checks" as never) as any)
    .update({ status: "settled", settlement_method: parsed.data.method, settled_at: new Date().toISOString(), reservation_id: reservationId })
    .eq("id", parsed.data.check_id)
    .eq("hotel_id", hotel.id)
    .eq("status", "open")
    .select("id");
  if (settleError) actionError(path, settleError.message);
  if (!claimed?.length) actionError(path, "This check is already closed.");

  if (parsed.data.method === "room") {
    const postingDate = hotelToday(hotel.timezone);
    const entries = lines
      .map((line) => ({
        hotel_id: hotel.id,
        reservation_id: reservationId,
        entry_type: "charge",
        source: "pos",
        external_ref: parsed.data.check_id,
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
    if (entries.length === 0) {
      // Nothing chargeable — undo the claim so the check can be handled again.
      await (supabase.from("pos_checks" as never) as any).update({ status: "open", settlement_method: null, settled_at: null }).eq("id", parsed.data.check_id).eq("hotel_id", hotel.id);
      actionError(path, "Nothing to charge (all lines are zero).");
    }
    const { error } = await (supabase.from("folio_entries" as never) as any).insert(entries);
    if (error) {
      // Posting failed after the claim — revert so the check is not stuck as
      // "settled" with no matching folio charge.
      await (supabase.from("pos_checks" as never) as any).update({ status: "open", settlement_method: null, settled_at: null }).eq("id", parsed.data.check_id).eq("hotel_id", hotel.id);
      actionError(path, describeDbError(error, "Could not post to the folio."));
    }
  }

  revalidatePos(parsed.data.check_id);
  redirect(parsed.data.method === "room" && reservationId ? `/reservations?selected=${reservationId}&tab=folio` : listPath);
}
