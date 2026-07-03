/* eslint-disable @typescript-eslint/no-explicit-any */
"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getCurrentHotel, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { billingSettingsSchema, memberAddSchema, memberRemoveSchema, memberRoleSchema, operationalSettingsSchema, productSchema, propertySettingsSchema, taxRateSchema, updateProductSchema, updateTaxRateSchema, boardTypeSchema, updateBoardTypeSchema, rateTypeSchema, updateRateTypeSchema, departmentSchema, updateDepartmentSchema, departmentGroupSchema, updateDepartmentGroupSchema, revenueCodeSchema, updateRevenueCodeSchema, definitionProductSchema, updateDefinitionProductSchema, agencySchema, updateAgencySchema, channelSchema, updateChannelSchema, marketSchema, updateMarketSchema, segmentGroupSchema, updateSegmentGroupSchema, segmentSchema, updateSegmentSchema, sourceCodeSchema, updateSourceCodeSchema, reasonSchema, updateReasonSchema, cancellationRuleSchema, updateCancellationRuleSchema } from "@/lib/validations/settings";
import { describeDbError, formString } from "@/server/actions/helpers";
import { seedHotelDefaults } from "@/server/seed-hotel-defaults";
import type { Json } from "@/types/database";

const path = "/settings";
const ok = (section: string) => `${path}?section=${section}&message=${encodeURIComponent("Saved.")}`;
const fail = (section: string, message: string): never => redirect(`${path}?section=${section}&error=${encodeURIComponent(message)}`);

async function hotelId(section: string) {
  const user = await requireUser();
  const hotel = await getCurrentHotel(user.id);
  if (!hotel) fail(section, "Create a hotel first.");
  return { user, hotel: hotel! };
}
function f(fd: FormData, key: string) { return formString(fd, key); }
function revalidateSettings() { revalidatePath(path); revalidatePath("/dashboard"); revalidatePath("/reception"); revalidatePath("/room-rack"); revalidatePath("/reservations"); }

export async function updatePropertySettingsAction(formData: FormData) {
  const { hotel } = await hotelId("property");
  const parsed = propertySettingsSchema.safeParse(Object.fromEntries(["name","address_street","address_zip","address_city","country","contact_phone","contact_email","website","timezone","currency","default_language","checkin_time","checkout_time"].map((k) => [k, f(formData, k)])));
  if (!parsed.success) fail("property", parsed.error.issues[0]?.message ?? "Invalid property data.");
  const supabase = await createClient();
  const { error } = await supabase.from("hotels").update(parsed.data!).eq("id", hotel.id);
  if (error) fail("property", error.message);
  // Country defaults follow the selection automatically: fill in any missing
  // definitions of the saved country pack (insert-missing-only, never edits).
  await seedHotelDefaults(supabase, hotel.id, parsed.data!.currency, parsed.data!.country);
  revalidateSettings(); redirect(ok("property"));
}

// Backfill the country default pack (taxes, departments, revenue codes,
// products, POS, board/rate types, room types, age bands, rate plans) for an
// existing hotel. Row-level idempotent: only missing codes are added, existing
// definitions are never overwritten.
export async function applyCountryDefaultsAction() {
  const { hotel } = await hotelId("property");
  const supabase = await createClient();
  await seedHotelDefaults(supabase, hotel.id, hotel.currency, hotel.country);
  revalidateSettings(); redirect(ok("property"));
}

export async function updateBillingSettingsAction(formData: FormData) {
  const { hotel } = await hotelId("billing");
  const parsed = billingSettingsSchema.safeParse(Object.fromEntries(["legal_name","legal_address","tax_id","commercial_register","iban","bic","invoice_footer","city_tax_cents"].map((k) => [k, f(formData, k)])));
  if (!parsed.success) fail("billing", parsed.error.issues[0]?.message ?? "Invalid billing data.");
  const supabase = await createClient();
  const { error } = await supabase.from("hotels").update(parsed.data!).eq("id", hotel.id);
  if (error) fail("billing", error.message);
  revalidateSettings(); redirect(ok("billing"));
}

export async function createTaxRateAction(formData: FormData) {
  await requireUser();
  const parsed = taxRateSchema.safeParse({ hotel_id: f(formData,"hotel_id"), name: f(formData,"name"), rate_percent: f(formData,"rate_percent"), kind: f(formData,"kind"), is_active: formData.get("is_active") ?? false });
  if (!parsed.success) fail("billing", parsed.error.issues[0]?.message ?? "Invalid tax rate.");
  const supabase = await createClient();
  const { error } = await supabase.from("tax_rates").insert(parsed.data!);
  if (error) fail("billing", error.message);
  revalidateSettings(); redirect(ok("billing"));
}
export async function updateTaxRateAction(formData: FormData) {
  await requireUser();
  const parsed = updateTaxRateSchema.safeParse({ id: f(formData,"id"), hotel_id: f(formData,"hotel_id"), name: f(formData,"name"), rate_percent: f(formData,"rate_percent"), kind: f(formData,"kind"), is_active: formData.get("is_active") ?? false });
  if (!parsed.success) fail("billing", parsed.error.issues[0]?.message ?? "Invalid tax rate.");
  const { id, ...data } = parsed.data!;
  const supabase = await createClient();
  const { error } = await supabase.from("tax_rates").update(data).eq("id", id).eq("hotel_id", data.hotel_id);
  if (error) fail("billing", error.message);
  revalidateSettings(); redirect(ok("billing"));
}
export async function deleteTaxRateAction(formData: FormData) {
  await requireUser(); const id = f(formData,"id"); const hotel_id = f(formData,"hotel_id");
  const supabase = await createClient();
  const { error } = await supabase.from("tax_rates").delete().eq("id", id).eq("hotel_id", hotel_id);
  if (error) fail("billing", describeDbError(error, "Could not delete tax rate."));
  revalidateSettings(); redirect(ok("billing"));
}

export async function createProductAction(formData: FormData) {
  await requireUser();
  const parsed = productSchema.safeParse({ hotel_id: f(formData,"hotel_id"), code: f(formData,"code"), name: f(formData,"name"), category: f(formData,"category"), kind: f(formData,"kind"), unit_price_gross_cents: f(formData,"unit_price_gross_cents") || "0", is_active: formData.get("is_active") ?? false });
  if (!parsed.success) fail("products", parsed.error.issues[0]?.message ?? "Invalid product.");
  const supabase = await createClient();
  const { error } = await supabase.from("products").insert(parsed.data!);
  if (error) fail("products", describeDbError(error, "Could not add product."));
  revalidateSettings(); redirect(ok("products"));
}
export async function updateProductAction(formData: FormData) {
  await requireUser();
  const parsed = updateProductSchema.safeParse({ id: f(formData,"id"), hotel_id: f(formData,"hotel_id"), code: f(formData,"code"), name: f(formData,"name"), category: f(formData,"category"), kind: f(formData,"kind"), unit_price_gross_cents: f(formData,"unit_price_gross_cents") || "0", is_active: formData.get("is_active") ?? false });
  if (!parsed.success) fail("products", parsed.error.issues[0]?.message ?? "Invalid product.");
  const { id, ...data } = parsed.data!;
  const supabase = await createClient();
  const { error } = await supabase.from("products").update(data).eq("id", id).eq("hotel_id", data.hotel_id);
  if (error) fail("products", describeDbError(error, "Could not update product."));
  revalidateSettings(); redirect(ok("products"));
}
export async function deleteProductAction(formData: FormData) {
  await requireUser(); const id = f(formData,"id"); const hotel_id = f(formData,"hotel_id");
  const supabase = await createClient();
  const { error } = await supabase.from("products").delete().eq("id", id).eq("hotel_id", hotel_id);
  if (error) fail("products", describeDbError(error, "Could not delete product."));
  revalidateSettings(); redirect(ok("products"));
}

export async function updateOperationalSettingsAction(formData: FormData) {
  const { hotel } = await hotelId("operations");
  const parsed = operationalSettingsSchema.safeParse({ auto_dirty_on_checkout: formData.get("auto_dirty_on_checkout") ?? false, require_inspection_before_sellable: formData.get("require_inspection_before_sellable") ?? false, default_reservation_status: f(formData,"default_reservation_status") || "confirmed", cash_handling_enabled: formData.get("cash_handling_enabled") ?? false, fiscalization_mode: f(formData,"fiscalization_mode") || "none", fiscal_provider_name: f(formData,"fiscal_provider_name"), fiscal_provider_credentials: f(formData,"fiscal_provider_credentials") });
  if (!parsed.success) fail("operations", parsed.error.issues[0]?.message ?? "Invalid operational settings.");
  const supabase = await createClient();
  const currentSettings: Record<string, Json | undefined> = hotel.settings && typeof hotel.settings === "object" && !Array.isArray(hotel.settings) ? hotel.settings : {};
  const { error } = await supabase.from("hotels").update({
    settings: {
      ...currentSettings,
      ...parsed.data!,
      posTheme: currentSettings.posTheme,
    },
  }).eq("id", hotel.id);
  if (error) fail("operations", error.message);
  revalidateSettings(); redirect(ok("operations"));
}

async function ensureOwner(hotel_id: string, user_id: string) {
  const supabase = await createClient();
  const { data } = await supabase.from("hotel_members").select("role").eq("hotel_id", hotel_id).eq("user_id", user_id).maybeSingle();
  return data?.role === "owner";
}
// Adds an already-registered user to the hotel team by email. Insertion goes
// through the SECURITY DEFINER function add_hotel_member_by_email, which
// re-checks owner permission server-side; there is no client INSERT policy on
// hotel_members.
export async function addMemberByEmailAction(formData: FormData) {
  const { user, hotel } = await hotelId("team");
  if (!(await ensureOwner(hotel.id, user.id))) fail("team", "Only owners can add team members.");
  const parsed = memberAddSchema.safeParse({ email: f(formData, "email"), role: f(formData, "role") || "staff" });
  if (!parsed.success) fail("team", parsed.error.issues[0]?.message ?? "Invalid member.");
  const supabase = await createClient();
  const { error } = await (supabase as any).rpc("add_hotel_member_by_email", {
    target_hotel_id: hotel.id,
    member_email: parsed.data!.email,
    member_role: parsed.data!.role,
  });
  if (error) fail("team", error.message);
  revalidateSettings(); redirect(ok("team"));
}

export async function updateMemberRoleAction(formData: FormData) {
  const { user, hotel } = await hotelId("team");
  if (!(await ensureOwner(hotel.id, user.id))) fail("team", "Only owners can manage team roles.");
  const parsed = memberRoleSchema.safeParse({ member_id: f(formData,"member_id"), role: f(formData,"role") });
  if (!parsed.success) fail("team", "Invalid member role.");
  const supabase = await createClient();
  const { data: owners } = await supabase.from("hotel_members").select("id").eq("hotel_id", hotel.id).eq("role", "owner");
  const targetIsOwner = owners?.some((o) => o.id === parsed.data!.member_id);
  if (targetIsOwner && parsed.data!.role !== "owner" && (owners?.length ?? 0) <= 1) fail("team", "The last owner cannot be demoted.");
  // Cast: generated DB types predate the extended role catalog (see
  // 202607020001_team_roles_member_add.sql); regenerate via `npm run supabase:types`.
  const { error } = await supabase.from("hotel_members").update({ role: parsed.data!.role as "owner" | "staff" }).eq("id", parsed.data!.member_id).eq("hotel_id", hotel.id);
  if (error) fail("team", error.message);
  revalidateSettings(); redirect(ok("team"));
}
export async function removeMemberAction(formData: FormData) {
  const { user, hotel } = await hotelId("team");
  if (!(await ensureOwner(hotel.id, user.id))) fail("team", "Only owners can remove team members.");
  const parsed = memberRemoveSchema.safeParse({ member_id: f(formData,"member_id") });
  if (!parsed.success) fail("team", "Invalid member.");
  const supabase = await createClient();
  const { data: owners } = await supabase.from("hotel_members").select("id").eq("hotel_id", hotel.id).eq("role", "owner");
  if (owners?.some((o) => o.id === parsed.data!.member_id) && (owners?.length ?? 0) <= 1) fail("team", "The last owner cannot be removed.");
  const { error } = await supabase.from("hotel_members").delete().eq("id", parsed.data!.member_id).eq("hotel_id", hotel.id);
  if (error) fail("team", error.message);
  revalidateSettings(); redirect(ok("team"));
}

type DefinitionSection = "board-types" | "rate-types" | "departments" | "department-groups" | "revenue-codes" | "products" | "agencies" | "channels" | "markets" | "segment-groups" | "segments" | "source-codes" | "reasons" | "cancellation-rules";
const definitionPaths = ["/settings"];
function revalidateDefinitions() { definitionPaths.forEach((p) => revalidatePath(p)); revalidatePath("/reservations"); revalidatePath("/invoices"); }
// Checkbox-style keys are read as present/absent; everything else is trimmed text.
const BOOLEAN_DEFINITION_KEYS = new Set(["is_active", "is_default", "posts_to_folio", "mobile_pos_active", "digital_pos_active", "printer_service", "cloud_printer", "document_number_required", "spa_active", "golf_active", "accommodation_tax", "discount_allowed"]);
function valuesFor(formData: FormData, keys: string[]) { return Object.fromEntries(keys.map((key) => [key, BOOLEAN_DEFINITION_KEYS.has(key) ? (formData.get(key) ?? false) : f(formData, key)])); }
async function insertDefinition(table: string, section: DefinitionSection, data: Record<string, unknown>) { const supabase = await createClient(); const { error } = await (supabase.from(table as never) as any).insert(data); if (error) fail(section, describeDbError(error, "Could not add definition.")); revalidateDefinitions(); redirect(ok(section)); }
async function updateDefinition(table: string, section: DefinitionSection, id: string, hotel_id: string, data: Record<string, unknown>) { const supabase = await createClient(); const { error } = await (supabase.from(table as never) as any).update(data).eq("id", id).eq("hotel_id", hotel_id); if (error) fail(section, describeDbError(error, "Could not update definition.")); revalidateDefinitions(); redirect(ok(section)); }
async function deleteOrDeactivateDefinition(table: string, section: DefinitionSection, id: string, hotel_id: string) { const supabase = await createClient(); const q = (supabase.from(table as never) as any); const { error } = await q.delete().eq("id", id).eq("hotel_id", hotel_id); if (error) { const { error: updateError } = await q.update({ is_active: false }).eq("id", id).eq("hotel_id", hotel_id); if (updateError) fail(section, describeDbError(error, "Could not delete or deactivate definition.")); } revalidateDefinitions(); redirect(ok(section)); }

export async function createBoardTypeAction(formData: FormData) { await requireUser(); const parsed = boardTypeSchema.safeParse(valuesFor(formData, ["hotel_id","code","name","description","adult_extra_price_cents","child_extra_price_cents","unit_extra_price_cents","is_active"])); if (!parsed.success) fail("board-types", parsed.error.issues[0]?.message ?? "Invalid board type."); await insertDefinition("board_types", "board-types", parsed.data!); }
export async function updateBoardTypeAction(formData: FormData) { await requireUser(); const parsed = updateBoardTypeSchema.safeParse(valuesFor(formData, ["id","hotel_id","code","name","description","adult_extra_price_cents","child_extra_price_cents","unit_extra_price_cents","is_active"])); if (!parsed.success) fail("board-types", parsed.error.issues[0]?.message ?? "Invalid board type."); const { id, hotel_id, ...data } = parsed.data!; await updateDefinition("board_types", "board-types", id, hotel_id, data); }
export async function deleteBoardTypeAction(formData: FormData) { await requireUser(); await deleteOrDeactivateDefinition("board_types", "board-types", f(formData,"id"), f(formData,"hotel_id")); }

export async function createRateTypeAction(formData: FormData) { await requireUser(); const parsed = rateTypeSchema.safeParse(valuesFor(formData, ["hotel_id","code","name","description","currency","is_active","is_default"])); if (!parsed.success) fail("rate-types", parsed.error.issues[0]?.message ?? "Invalid rate type."); await insertDefinition("rate_types", "rate-types", parsed.data!); }
export async function updateRateTypeAction(formData: FormData) { await requireUser(); const parsed = updateRateTypeSchema.safeParse(valuesFor(formData, ["id","hotel_id","code","name","description","currency","is_active","is_default"])); if (!parsed.success) fail("rate-types", parsed.error.issues[0]?.message ?? "Invalid rate type."); const { id, hotel_id, ...data } = parsed.data!; await updateDefinition("rate_types", "rate-types", id, hotel_id, data); }
export async function deleteRateTypeAction(formData: FormData) { await requireUser(); await deleteOrDeactivateDefinition("rate_types", "rate-types", f(formData,"id"), f(formData,"hotel_id")); }

const departmentKeys = ["code","name","type","default_revenue_code_id","department_group_id","invoice_name","account_code","extra_code","department_group2","food_warehouse","beverage_warehouse","pos_display_order","bkm_id","mobile_pos_active","digital_pos_active","printer_service","cloud_printer","document_number_required","spa_active","golf_active","is_active"];
export async function createDepartmentAction(formData: FormData) { await requireUser(); const parsed = departmentSchema.safeParse(valuesFor(formData, ["hotel_id",...departmentKeys])); if (!parsed.success) fail("departments", parsed.error.issues[0]?.message ?? "Invalid department."); await insertDefinition("departments", "departments", parsed.data!); }
export async function updateDepartmentAction(formData: FormData) { await requireUser(); const parsed = updateDepartmentSchema.safeParse(valuesFor(formData, ["id","hotel_id",...departmentKeys])); if (!parsed.success) fail("departments", parsed.error.issues[0]?.message ?? "Invalid department."); const { id, hotel_id, ...data } = parsed.data!; await updateDefinition("departments", "departments", id, hotel_id, data); }
export async function deleteDepartmentAction(formData: FormData) { await requireUser(); await deleteOrDeactivateDefinition("departments", "departments", f(formData,"id"), f(formData,"hotel_id")); }

export async function createDepartmentGroupAction(formData: FormData) { await requireUser(); const parsed = departmentGroupSchema.safeParse(valuesFor(formData, ["hotel_id","name","is_active"])); if (!parsed.success) fail("department-groups", parsed.error.issues[0]?.message ?? "Invalid department group."); await insertDefinition("department_groups", "department-groups", parsed.data!); }
export async function updateDepartmentGroupAction(formData: FormData) { await requireUser(); const parsed = updateDepartmentGroupSchema.safeParse(valuesFor(formData, ["id","hotel_id","name","is_active"])); if (!parsed.success) fail("department-groups", parsed.error.issues[0]?.message ?? "Invalid department group."); const { id, hotel_id, ...data } = parsed.data!; await updateDefinition("department_groups", "department-groups", id, hotel_id, data); }
export async function deleteDepartmentGroupAction(formData: FormData) { await requireUser(); await deleteOrDeactivateDefinition("department_groups", "department-groups", f(formData,"id"), f(formData,"hotel_id")); }

const revenueCodeKeys = ["code","name","department_id","kind","tax_rate_id","default_price_cents","extra_code","tax2_percent","tax3_percent","accommodation_tax","discount_allowed","cash_register_type","revenue_main_group","invoice_revenue_group","tax_exemption_code","is_active","posts_to_folio"];
export async function createRevenueCodeAction(formData: FormData) { await requireUser(); const parsed = revenueCodeSchema.safeParse(valuesFor(formData, ["hotel_id",...revenueCodeKeys])); if (!parsed.success) fail("revenue-codes", parsed.error.issues[0]?.message ?? "Invalid revenue code."); await insertDefinition("revenue_codes", "revenue-codes", parsed.data!); }
export async function updateRevenueCodeAction(formData: FormData) { await requireUser(); const parsed = updateRevenueCodeSchema.safeParse(valuesFor(formData, ["id","hotel_id",...revenueCodeKeys])); if (!parsed.success) fail("revenue-codes", parsed.error.issues[0]?.message ?? "Invalid revenue code."); const { id, hotel_id, ...data } = parsed.data!; await updateDefinition("revenue_codes", "revenue-codes", id, hotel_id, data); }
export async function deleteRevenueCodeAction(formData: FormData) { await requireUser(); await deleteOrDeactivateDefinition("revenue_codes", "revenue-codes", f(formData,"id"), f(formData,"hotel_id")); }

export async function createDefinitionProductAction(formData: FormData) { await requireUser(); const parsed = definitionProductSchema.safeParse(valuesFor(formData, ["hotel_id","code","name","department_id","revenue_code_id","tax_rate_id","price_gross_cents","unit","is_active","description"])); if (!parsed.success) fail("products", parsed.error.issues[0]?.message ?? "Invalid product."); await insertDefinition("products", "products", { ...parsed.data!, unit_price_gross_cents: parsed.data!.price_gross_cents, kind: "extra" }); }
export async function updateDefinitionProductAction(formData: FormData) { await requireUser(); const parsed = updateDefinitionProductSchema.safeParse(valuesFor(formData, ["id","hotel_id","code","name","department_id","revenue_code_id","tax_rate_id","price_gross_cents","unit","is_active","description"])); if (!parsed.success) fail("products", parsed.error.issues[0]?.message ?? "Invalid product."); const { id, hotel_id, ...data } = parsed.data!; await updateDefinition("products", "products", id, hotel_id, { ...data, unit_price_gross_cents: data.price_gross_cents }); }

export async function createAgencyAction(formData: FormData) { await requireUser(); const parsed = agencySchema.safeParse(valuesFor(formData, ["hotel_id","code","name","type","contact_person","email","phone","address","tax_id","commission_percent","default_rate_type_id","default_payment_terms","is_active","notes"])); if (!parsed.success) fail("agencies", parsed.error.issues[0]?.message ?? "Invalid agency."); await insertDefinition("agencies", "agencies", parsed.data!); }
export async function updateAgencyAction(formData: FormData) { await requireUser(); const parsed = updateAgencySchema.safeParse(valuesFor(formData, ["id","hotel_id","code","name","type","contact_person","email","phone","address","tax_id","commission_percent","default_rate_type_id","default_payment_terms","is_active","notes"])); if (!parsed.success) fail("agencies", parsed.error.issues[0]?.message ?? "Invalid agency."); const { id, hotel_id, ...data } = parsed.data!; await updateDefinition("agencies", "agencies", id, hotel_id, data); }
export async function deleteAgencyAction(formData: FormData) { await requireUser(); await deleteOrDeactivateDefinition("agencies", "agencies", f(formData,"id"), f(formData,"hotel_id")); }

export async function createChannelAction(formData: FormData) { await requireUser(); const parsed = channelSchema.safeParse(valuesFor(formData, ["hotel_id","name","channel_type","agency_id","is_active"])); if (!parsed.success) fail("channels", parsed.error.issues[0]?.message ?? "Invalid channel."); await insertDefinition("channels", "channels", parsed.data!); }
export async function updateChannelAction(formData: FormData) { await requireUser(); const parsed = updateChannelSchema.safeParse(valuesFor(formData, ["id","hotel_id","name","channel_type","agency_id","is_active"])); if (!parsed.success) fail("channels", parsed.error.issues[0]?.message ?? "Invalid channel."); const { id, hotel_id, ...data } = parsed.data!; await updateDefinition("channels", "channels", id, hotel_id, data); }
export async function deleteChannelAction(formData: FormData) { await requireUser(); await deleteOrDeactivateDefinition("channels", "channels", f(formData,"id"), f(formData,"hotel_id")); }

// ── Reservation classification & rules ──
export async function createMarketAction(formData: FormData) { await requireUser(); const parsed = marketSchema.safeParse(valuesFor(formData, ["hotel_id","code","name","description","is_active"])); if (!parsed.success) fail("markets", parsed.error.issues[0]?.message ?? "Invalid market."); await insertDefinition("markets", "markets", parsed.data!); }
export async function updateMarketAction(formData: FormData) { await requireUser(); const parsed = updateMarketSchema.safeParse(valuesFor(formData, ["id","hotel_id","code","name","description","is_active"])); if (!parsed.success) fail("markets", parsed.error.issues[0]?.message ?? "Invalid market."); const { id, hotel_id, ...data } = parsed.data!; await updateDefinition("markets", "markets", id, hotel_id, data); }
export async function deleteMarketAction(formData: FormData) { await requireUser(); await deleteOrDeactivateDefinition("markets", "markets", f(formData,"id"), f(formData,"hotel_id")); }

export async function createSegmentGroupAction(formData: FormData) { await requireUser(); const parsed = segmentGroupSchema.safeParse(valuesFor(formData, ["hotel_id","name","is_active"])); if (!parsed.success) fail("segment-groups", parsed.error.issues[0]?.message ?? "Invalid segment group."); await insertDefinition("segment_groups", "segment-groups", parsed.data!); }
export async function updateSegmentGroupAction(formData: FormData) { await requireUser(); const parsed = updateSegmentGroupSchema.safeParse(valuesFor(formData, ["id","hotel_id","name","is_active"])); if (!parsed.success) fail("segment-groups", parsed.error.issues[0]?.message ?? "Invalid segment group."); const { id, hotel_id, ...data } = parsed.data!; await updateDefinition("segment_groups", "segment-groups", id, hotel_id, data); }
export async function deleteSegmentGroupAction(formData: FormData) { await requireUser(); await deleteOrDeactivateDefinition("segment_groups", "segment-groups", f(formData,"id"), f(formData,"hotel_id")); }

export async function createSegmentAction(formData: FormData) { await requireUser(); const parsed = segmentSchema.safeParse(valuesFor(formData, ["hotel_id","code","name","segment_group_id","is_active"])); if (!parsed.success) fail("segments", parsed.error.issues[0]?.message ?? "Invalid segment."); await insertDefinition("segments", "segments", parsed.data!); }
export async function updateSegmentAction(formData: FormData) { await requireUser(); const parsed = updateSegmentSchema.safeParse(valuesFor(formData, ["id","hotel_id","code","name","segment_group_id","is_active"])); if (!parsed.success) fail("segments", parsed.error.issues[0]?.message ?? "Invalid segment."); const { id, hotel_id, ...data } = parsed.data!; await updateDefinition("segments", "segments", id, hotel_id, data); }
export async function deleteSegmentAction(formData: FormData) { await requireUser(); await deleteOrDeactivateDefinition("segments", "segments", f(formData,"id"), f(formData,"hotel_id")); }

export async function createSourceCodeAction(formData: FormData) { await requireUser(); const parsed = sourceCodeSchema.safeParse(valuesFor(formData, ["hotel_id","code","name","category","is_active"])); if (!parsed.success) fail("source-codes", parsed.error.issues[0]?.message ?? "Invalid source code."); await insertDefinition("source_codes", "source-codes", parsed.data!); }
export async function updateSourceCodeAction(formData: FormData) { await requireUser(); const parsed = updateSourceCodeSchema.safeParse(valuesFor(formData, ["id","hotel_id","code","name","category","is_active"])); if (!parsed.success) fail("source-codes", parsed.error.issues[0]?.message ?? "Invalid source code."); const { id, hotel_id, ...data } = parsed.data!; await updateDefinition("source_codes", "source-codes", id, hotel_id, data); }
export async function deleteSourceCodeAction(formData: FormData) { await requireUser(); await deleteOrDeactivateDefinition("source_codes", "source-codes", f(formData,"id"), f(formData,"hotel_id")); }

export async function createReasonAction(formData: FormData) { await requireUser(); const parsed = reasonSchema.safeParse(valuesFor(formData, ["hotel_id","code","name","reason_type","is_active"])); if (!parsed.success) fail("reasons", parsed.error.issues[0]?.message ?? "Invalid reason."); await insertDefinition("reasons", "reasons", parsed.data!); }
export async function updateReasonAction(formData: FormData) { await requireUser(); const parsed = updateReasonSchema.safeParse(valuesFor(formData, ["id","hotel_id","code","name","reason_type","is_active"])); if (!parsed.success) fail("reasons", parsed.error.issues[0]?.message ?? "Invalid reason."); const { id, hotel_id, ...data } = parsed.data!; await updateDefinition("reasons", "reasons", id, hotel_id, data); }
export async function deleteReasonAction(formData: FormData) { await requireUser(); await deleteOrDeactivateDefinition("reasons", "reasons", f(formData,"id"), f(formData,"hotel_id")); }

export async function createCancellationRuleAction(formData: FormData) { await requireUser(); const parsed = cancellationRuleSchema.safeParse(valuesFor(formData, ["hotel_id","code","name","days_before_arrival","penalty_type","penalty_value","option_days","description","is_active"])); if (!parsed.success) fail("cancellation-rules", parsed.error.issues[0]?.message ?? "Invalid cancellation rule."); await insertDefinition("cancellation_rules", "cancellation-rules", parsed.data!); }
export async function updateCancellationRuleAction(formData: FormData) { await requireUser(); const parsed = updateCancellationRuleSchema.safeParse(valuesFor(formData, ["id","hotel_id","code","name","days_before_arrival","penalty_type","penalty_value","option_days","description","is_active"])); if (!parsed.success) fail("cancellation-rules", parsed.error.issues[0]?.message ?? "Invalid cancellation rule."); const { id, hotel_id, ...data } = parsed.data!; await updateDefinition("cancellation_rules", "cancellation-rules", id, hotel_id, data); }
export async function deleteCancellationRuleAction(formData: FormData) { await requireUser(); await deleteOrDeactivateDefinition("cancellation_rules", "cancellation-rules", f(formData,"id"), f(formData,"hotel_id")); }
