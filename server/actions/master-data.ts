/* eslint-disable @typescript-eslint/no-explicit-any */
"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getCurrentMembership, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { appErrorMessage } from "@/lib/app-errors";
import { getAppLanguage } from "@/lib/i18n";
import { hasPermission } from "@/lib/auth/permissions";
import { syncHotelCurrencyRates } from "@/lib/currencies/sync";
import {
  currencyIdSchema,
  currencySchema,
  paymentMethodIdSchema,
  posTableIdSchema,
  posTableSchema,
  updateCurrencySchema,
  updatePosTableSchema,
} from "@/lib/validations/master-data";
import { describeDbError, formString } from "@/server/actions/helpers";
import { runDefinitionMutation } from "@/server/reference-management/service";
import type { ReferenceMutationResult } from "@/lib/reference-management/types";

const settingsPath = "/settings";
function f(fd: FormData, key: string) {
  return formString(fd, key);
}
function ok(section: string, message = "Saved.") {
  return `${settingsPath}?section=${section}&message=${encodeURIComponent(message)}`;
}
function fail(section: string, message: string): never {
  redirect(`${settingsPath}?section=${section}&error=${encodeURIComponent(message)}`);
}
async function requireHotel(section: string) {
  const user = await requireUser();
  const membership = await getCurrentMembership(user.id);
  if (!membership) fail(section, "Create a hotel first.");
  if (!hasPermission(membership.role, "view_profile.hotel_manage")) fail(section, appErrorMessage("role_not_allowed", await getAppLanguage()));
  return membership.hotel;
}
// POS table definitions are administrative master data — only owner/manager may
// write them (RLS on pos_tables is the hard backstop). Enforced in every table
// mutation, not merely by hiding the Settings UI.
async function requireTableManager(section: string) {
  const user = await requireUser();
  const membership = await getCurrentMembership(user.id);
  if (!membership) fail(section, "Create a hotel first.");
  if (!["owner", "manager"].includes(membership.role)) fail(section, appErrorMessage("role_not_allowed"));
  return membership.hotel;
}
function revalidateAll() {
  ["/settings", "/pos", "/dashboard", "/payments", "/reservations"].forEach((p) => revalidatePath(p));
}

// ---- Currencies ----------------------------------------------------------

export async function createCurrencyAction(formData: FormData) {
  const hotel = await requireHotel("currency");
  const parsed = currencySchema.safeParse({ hotel_id: hotel.id, code: f(formData, "code"), symbol: f(formData, "symbol"), decimals: f(formData, "decimals") || "2", exchange_rate: f(formData, "exchange_rate") || "1", auto_update: formData.get("auto_update") ?? false });
  if (!parsed.success) fail("currency", parsed.error.issues[0]?.message ?? "Invalid currency.");
  const supabase = await createClient();
  const { error } = await (supabase.from("currencies" as never) as any).insert(parsed.data);
  if (error) fail("currency", describeDbError(error, "Could not add currency."));
  revalidateAll();
  redirect(ok("currency"));
}

export async function updateCurrencyAction(formData: FormData) {
  const hotel = await requireHotel("currency");
  const parsed = updateCurrencySchema.safeParse({ id: f(formData, "id"), hotel_id: hotel.id, code: f(formData, "code"), symbol: f(formData, "symbol"), decimals: f(formData, "decimals") || "2", exchange_rate: f(formData, "exchange_rate") || "1", auto_update: formData.get("auto_update") ?? false });
  if (!parsed.success) fail("currency", parsed.error.issues[0]?.message ?? "Invalid currency.");
  const { id, ...data } = parsed.data;
  const supabase = await createClient();
  const { error } = await (supabase.from("currencies" as never) as any).update(data).eq("id", id).eq("hotel_id", hotel.id);
  if (error) fail("currency", describeDbError(error, "Could not update currency."));
  revalidateAll();
  redirect(ok("currency"));
}

export async function deleteCurrencyAction(formData: FormData) {
  const hotel = await requireHotel("currency");
  const parsed = currencyIdSchema.safeParse({ id: f(formData, "id"), hotel_id: hotel.id });
  if (!parsed.success) fail("currency", "Invalid currency.");
  const supabase = await createClient();
  const { data: target, error: targetError } = await (supabase.from("currencies" as never) as any).select("is_default").eq("id", parsed.data.id).eq("hotel_id", hotel.id).maybeSingle();
  if (targetError || !target) fail("currency", appErrorMessage("permission_denied", await getAppLanguage()));
  if (target.is_default) fail("currency", "Cannot delete the default currency.");
  const { error } = await (supabase.from("currencies" as never) as any).delete().eq("id", parsed.data.id).eq("hotel_id", hotel.id);
  if (error) fail("currency", describeDbError(error, "Could not delete currency."));
  revalidateAll();
  redirect(ok("currency"));
}

export async function setDefaultCurrencyAction(formData: FormData) {
  const hotel = await requireHotel("currency");
  const parsed = currencyIdSchema.safeParse({ id: f(formData, "id"), hotel_id: hotel.id });
  if (!parsed.success) fail("currency", "Invalid currency.");
  const supabase = await createClient();
  // Both updates run in one database transaction; an invalid target leaves the old default intact.
  const { error } = await (supabase as any).rpc("set_default_hotel_currency", { p_hotel_id: hotel.id, p_currency_id: parsed.data.id });
  if (error) fail("currency", describeDbError(error, "Could not set default currency."));
  revalidateAll();
  redirect(ok("currency"));
}

export async function syncCurrencyRatesAction() {
  const hotel = await requireHotel("currency");
  const supabase = await createClient();
  const updated = await syncHotelCurrencyRates(supabase, hotel.id);
  revalidateAll();
  redirect(ok("currency", `Synced ${updated} currencies.`));
}

// ---- Payment methods -----------------------------------------------------

// Payment-method create/update run through the SAME authoritative mutation
// service the contextual editors use (owner/manager policy, PATCH-safe update,
// safe structured errors); Settings keeps its redirect UI.
export async function createPaymentMethodAction(formData: FormData) {
  const result = await runDefinitionMutation("payment_method", "create", readPaymentMethodValues(formData));
  if (!result.ok) fail("payment-methods", paymentMethodMessage(result));
  revalidateAll();
  redirect(ok("payment-methods"));
}

export async function updatePaymentMethodAction(formData: FormData) {
  const result = await runDefinitionMutation("payment_method", "update", readPaymentMethodValues(formData), f(formData, "id"));
  if (!result.ok) fail("payment-methods", paymentMethodMessage(result));
  revalidateAll();
  redirect(ok("payment-methods"));
}

function readPaymentMethodValues(formData: FormData) {
  return {
    code: f(formData, "code"),
    name: f(formData, "name"),
    kind: f(formData, "kind"),
    is_active: Boolean(formData.get("is_active")),
    sort_order: f(formData, "sort_order") || "0",
  };
}
function paymentMethodMessage(result: Extract<ReferenceMutationResult, { ok: false }>): string {
  if (result.code === "duplicate") return "A record with these values already exists.";
  if (result.code === "permission") return appErrorMessage("role_not_allowed");
  if (result.code === "validation") return result.message || "Invalid payment method.";
  return "Could not save the payment method.";
}

export async function deletePaymentMethodAction(formData: FormData) {
  const hotel = await requireHotel("payment-methods");
  const parsed = paymentMethodIdSchema.safeParse({ id: f(formData, "id"), hotel_id: hotel.id });
  if (!parsed.success) fail("payment-methods", "Invalid payment method.");
  const supabase = await createClient();
  const { error } = await (supabase.from("payment_methods" as never) as any).delete().eq("id", parsed.data.id).eq("hotel_id", hotel.id);
  if (error) fail("payment-methods", describeDbError(error, "Could not delete payment method."));
  revalidateAll();
  redirect(ok("payment-methods"));
}

// ---- POS tables ----------------------------------------------------------
// POS table administration lives in Settings → POS Definitions. The bar terminal
// still reads pos_tables, so its cache is revalidated too.

const posDefinitionsSection = "pos-definitions";
function posOk(message = "Saved.") {
  return ok(posDefinitionsSection, message);
}
function posFail(message: string): never {
  fail(posDefinitionsSection, message);
}
function revalidatePosDefinitions() {
  revalidatePath(settingsPath);
  revalidatePath("/bar-pos");
}

export async function createPosTableAction(formData: FormData) {
  const hotel = await requireTableManager(posDefinitionsSection);
  const parsed = posTableSchema.safeParse({ hotel_id: hotel.id, outlet_id: f(formData, "outlet_id"), name: f(formData, "name"), capacity: f(formData, "capacity") || "4", active: formData.get("active") ?? false });
  if (!parsed.success) posFail(parsed.error.issues[0]?.message ?? "Invalid table.");
  const supabase = await createClient();
  const { error } = await (supabase.from("pos_tables" as never) as any).insert(parsed.data);
  if (error) posFail(describeDbError(error, "Could not add table."));
  revalidatePosDefinitions();
  redirect(posOk());
}

export async function updatePosTableAction(formData: FormData) {
  const hotel = await requireTableManager(posDefinitionsSection);
  const parsed = updatePosTableSchema.safeParse({ id: f(formData, "id"), hotel_id: hotel.id, outlet_id: f(formData, "outlet_id"), name: f(formData, "name"), capacity: f(formData, "capacity") || "4", active: formData.get("active") ?? false });
  if (!parsed.success) posFail(parsed.error.issues[0]?.message ?? "Invalid table.");
  const { id, ...data } = parsed.data;
  const supabase = await createClient();
  const { error } = await (supabase.from("pos_tables" as never) as any).update(data).eq("id", id).eq("hotel_id", hotel.id);
  if (error) posFail(describeDbError(error, "Could not update table."));
  revalidatePosDefinitions();
  redirect(posOk());
}

export async function deletePosTableAction(formData: FormData) {
  const hotel = await requireTableManager(posDefinitionsSection);
  const parsed = posTableIdSchema.safeParse({ id: f(formData, "id"), hotel_id: hotel.id });
  if (!parsed.success) posFail("Invalid table.");
  const supabase = await createClient();
  const { error } = await (supabase.from("pos_tables" as never) as any).delete().eq("id", parsed.data.id).eq("hotel_id", hotel.id);
  if (error) posFail(describeDbError(error, "Could not delete table."));
  revalidatePosDefinitions();
  redirect(posOk());
}
