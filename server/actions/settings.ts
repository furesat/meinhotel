/* eslint-disable @typescript-eslint/no-explicit-any */
"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getCurrentMembership, requireUser } from "@/lib/auth";
import { getAccountStrings } from "@/lib/account/i18n";
import { buildAccountMail } from "@/lib/account/mail";
import { getAppLanguage } from "@/lib/i18n";
import { getRksvStrings } from "@/lib/fiscalization/rksv-i18n";
import { sendMail } from "@/lib/mail/send";
import { createClient } from "@/lib/supabase/server";
import { accountMailReady, sendAccountLink, siteUrl } from "@/server/account/links";
import { billingSettingsSchema, memberAddSchema, memberRemoveSchema, memberRoleSchema, operationalSettingsSchema, productSchema, propertySettingsSchema, updateProductSchema, definitionProductSchema, updateDefinitionProductSchema } from "@/lib/validations/settings";
import { describeDbError, formString } from "@/server/actions/helpers";
import { appErrorMessage, toSafeErrorMessage } from "@/lib/app-errors";
import { hasPermission } from "@/lib/auth/permissions";
import { createRateLimiter } from "@/lib/website/rate-limit";
import { seedHotelDefaults } from "@/server/seed-hotel-defaults";
import type { Json } from "@/types/database";
import { editableColumns, runDefinitionMutation, type ReferenceValues } from "@/server/reference-management/service";
import type { ReferenceEntityKey, ReferenceMutationResult } from "@/lib/reference-management/types";

const path = "/settings";
const inviteLimiter = createRateLimiter({ limit: 20, windowMs: 60 * 60_000 });
const ok = (section: string) => `${path}?section=${section}&message=${encodeURIComponent("Saved.")}`;
const fail = (section: string, message: string): never => redirect(`${path}?section=${section}&error=${encodeURIComponent(message)}`);

async function hotelId(section: string, submittedHotelId?: unknown) {
  const user = await requireUser();
  const membership = await getCurrentMembership(user.id);
  if (!membership) fail(section, "Create a hotel first.");
  if (!hasPermission(membership!.role, "view_profile.hotel_manage")) fail(section, appErrorMessage("role_not_allowed", await getAppLanguage()));
  const hotel = membership!.hotel;
  if (submittedHotelId !== undefined && submittedHotelId !== hotel.id) fail(section, appErrorMessage("permission_denied", await getAppLanguage()));
  return { user, hotel };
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
  // Ortstaxe mode / percent / exemption / cap live in settings.cityTax; the
  // per-person-night amount stays in the city_tax_cents column.
  const mode = f(formData, "city_tax_mode") === "percent_of_accommodation" ? "percent_of_accommodation" : "per_person_night";
  const percent = Number(String(f(formData, "city_tax_percent") ?? "0").replace(",", "."));
  const maxNights = Number(f(formData, "city_tax_max_nights") ?? "0");
  if (!Number.isFinite(percent) || percent < 0 || percent > 100) fail("billing", "City tax % must be between 0 and 100.");
  if (!Number.isInteger(maxNights) || maxNights < 0) fail("billing", "Max. nights must be a whole number ≥ 0.");
  const currentSettings = hotel.settings && typeof hotel.settings === "object" && !Array.isArray(hotel.settings) ? (hotel.settings as Record<string, unknown>) : {};
  const settings = {
    ...currentSettings,
    cityTax: { mode, percent, maxNights, childrenExempt: formData.get("city_tax_children_exempt") === "on" },
  };
  const { error } = await supabase.from("hotels").update({ ...parsed.data!, settings: settings as never }).eq("id", hotel.id);
  if (error) fail("billing", error.message);
  revalidateSettings(); redirect(ok("billing"));
}

export async function createTaxRateAction(formData: FormData) { return runSettingsDefinition("tax_rate", "billing", "create", formData); }
export async function updateTaxRateAction(formData: FormData) { return runSettingsDefinition("tax_rate", "billing", "update", formData); }
export async function deleteTaxRateAction(formData: FormData) {
  const id = f(formData,"id"); const hotel_id = f(formData,"hotel_id"); await hotelId("billing", hotel_id);
  const supabase = await createClient();
  const { error } = await supabase.from("tax_rates").delete().eq("id", id).eq("hotel_id", hotel_id);
  if (error) fail("billing", describeDbError(error, "Could not delete tax rate."));
  revalidateSettings(); redirect(ok("billing"));
}

export async function createProductAction(formData: FormData) {
  await hotelId("products", f(formData,"hotel_id"));
  const parsed = productSchema.safeParse({ hotel_id: f(formData,"hotel_id"), code: f(formData,"code"), name: f(formData,"name"), category: f(formData,"category"), kind: f(formData,"kind"), unit_price_gross_cents: f(formData,"unit_price_gross_cents") || "0", is_active: formData.get("is_active") ?? false });
  if (!parsed.success) fail("products", parsed.error.issues[0]?.message ?? "Invalid product.");
  const supabase = await createClient();
  const { error } = await supabase.from("products").insert(parsed.data!);
  if (error) fail("products", describeDbError(error, "Could not add product."));
  revalidateSettings(); redirect(ok("products"));
}
export async function updateProductAction(formData: FormData) {
  await hotelId("products", f(formData,"hotel_id"));
  const parsed = updateProductSchema.safeParse({ id: f(formData,"id"), hotel_id: f(formData,"hotel_id"), code: f(formData,"code"), name: f(formData,"name"), category: f(formData,"category"), kind: f(formData,"kind"), unit_price_gross_cents: f(formData,"unit_price_gross_cents") || "0", is_active: formData.get("is_active") ?? false });
  if (!parsed.success) fail("products", parsed.error.issues[0]?.message ?? "Invalid product.");
  const { id, ...data } = parsed.data!;
  const supabase = await createClient();
  const { error } = await supabase.from("products").update(data).eq("id", id).eq("hotel_id", data.hotel_id);
  if (error) fail("products", describeDbError(error, "Could not update product."));
  revalidateSettings(); redirect(ok("products"));
}
export async function deleteProductAction(formData: FormData) {
  const id = f(formData,"id"); const hotel_id = f(formData,"hotel_id"); await hotelId("products", hotel_id);
  const supabase = await createClient();
  const { error } = await supabase.from("products").delete().eq("id", id).eq("hotel_id", hotel_id);
  if (error) fail("products", describeDbError(error, "Could not delete product."));
  revalidateSettings(); redirect(ok("products"));
}

export async function updateOperationalSettingsAction(formData: FormData) {
  const { hotel } = await hotelId("operations");
  const parsed = operationalSettingsSchema.safeParse({ auto_dirty_on_checkout: formData.get("auto_dirty_on_checkout") ?? false, require_inspection_before_sellable: formData.get("require_inspection_before_sellable") ?? false, default_reservation_status: f(formData,"default_reservation_status") || "confirmed", cash_handling_enabled: formData.get("cash_handling_enabled") ?? false, fiscalization_mode: f(formData,"fiscalization_mode") || "none", fiscal_provider_name: f(formData,"fiscal_provider_name") });
  if (!parsed.success) fail("operations", parsed.error.issues[0]?.message ?? "Invalid operational settings.");
  const supabase = await createClient();
  const currentSettings: Record<string, Json | undefined> = hotel.settings && typeof hotel.settings === "object" && !Array.isArray(hotel.settings) ? hotel.settings : {};
  const { error } = await supabase.from("hotels").update({
    settings: {
      ...currentSettings,
      ...parsed.data!,
      posTheme: currentSettings.posTheme,
      // Credentials never live in the member-readable settings JSON.
      fiscal_provider_credentials: undefined,
    },
  }).eq("id", hotel.id);
  if (error) fail("operations", error.message);
  revalidateSettings(); redirect(ok("operations"));
}

/**
 * RKSV setup (owner/manager): Kassen-ID and FinanzOnline registration date in
 * settings; the provider credentials go write-only to fiscal_provider_secrets
 * through the set_fiscal_provider_credentials RPC — never into settings.
 */
export async function saveRksvSettingsAction(formData: FormData) {
  const t = getRksvStrings(await getAppLanguage());
  const user = await requireUser();
  const membership = await getCurrentMembership(user.id);
  if (!membership) fail("operations", "Create a hotel first.");
  if (!["owner", "manager"].includes(membership!.role)) fail("operations", t.forbidden);
  const hotel = membership!.hotel;
  const cashRegisterId = f(formData, "rksv_cash_register_id");
  const registeredOn = f(formData, "rksv_registered_on");
  if (cashRegisterId && !/^[A-Za-z0-9._-]{1,64}$/.test(cashRegisterId)) fail("operations", t.checks.cashRegisterId);
  if (registeredOn && !/^\d{4}-\d{2}-\d{2}$/.test(registeredOn)) fail("operations", t.checks.registered);
  const supabase = await createClient();
  const currentSettings: Record<string, Json | undefined> = hotel.settings && typeof hotel.settings === "object" && !Array.isArray(hotel.settings) ? (hotel.settings as Record<string, Json | undefined>) : {};
  const { error } = await supabase.from("hotels").update({
    settings: { ...currentSettings, rksv_cash_register_id: cashRegisterId || null, rksv_registered_on: registeredOn || null },
  }).eq("id", hotel.id);
  if (error) fail("operations", error.message);
  const credentials = f(formData, "fiscal_provider_credentials");
  const clear = formData.get("clear_fiscal_provider_credentials") === "on";
  if (credentials || clear) {
    const { error: secretError } = await (supabase as any).rpc("set_fiscal_provider_credentials", {
      p_hotel_id: hotel.id,
      p_credentials: clear ? "" : credentials,
    });
    if (secretError) fail("operations", toSafeErrorMessage(new Error(secretError.message ?? "")));
  }
  revalidateSettings();
  redirect(`${path}?section=operations&message=${encodeURIComponent(t.saved)}`);
}

async function ensureOwner(hotel_id: string, user_id: string) {
  const supabase = await createClient();
  const { data } = await supabase.from("hotel_members").select("role").eq("hotel_id", hotel_id).eq("user_id", user_id).maybeSingle();
  return data?.role === "owner";
}
// Adds a person to the hotel team by email; someone without an account gets an
// invitation. Insertion goes through the SECURITY DEFINER function
// add_hotel_member_by_email, which re-checks owner permission server-side;
// there is no client INSERT policy on hotel_members.
export async function addMemberByEmailAction(formData: FormData) {
  const { user, hotel } = await hotelId("team");
  const language = await getAppLanguage();
  const t = getAccountStrings(language);
  if (!(await ensureOwner(hotel.id, user.id))) fail("team", t.invite.ownerOnly);
  const parsed = memberAddSchema.safeParse({ email: f(formData, "email"), role: f(formData, "role") || "staff" });
  if (!parsed.success) fail("team", t.errors.emailInvalid);
  const { email, role } = parsed.data!;
  // Invitations are e-mails to strangers in our name, so one person can only send so many.
  if (!inviteLimiter.check(user.id).allowed) fail("team", t.errors.tooMany);
  const supabase = await createClient();
  const addMember = async (): Promise<{ code?: string; message: string } | null> =>
    (await (supabase as any).rpc("add_hotel_member_by_email", { target_hotel_id: hotel.id, member_email: email, member_role: role })).error;

  // The invitation goes out in the hotel's language, not the owner's.
  const mail = { email, strings: getAccountStrings(hotel.default_language), hotel: hotel.name };
  const roleLabel = mail.strings.roles[role] ?? role;
  let notice = t.invite.added;
  if (accountMailReady()) {
    // Creates the account when there is none; refuses an address that already has one.
    const invitation = await sendAccountLink({ type: "invite", ...mail, role: roleLabel });
    if (!invitation.ok && invitation.code !== "email_exists" && invitation.code !== "user_already_exists") fail("team", t.errors[invitation.error]);
    const error = await addMember();
    if (error) fail("team", toSafeErrorMessage(new Error(error.message)));
    if (invitation.ok) notice = invitation.mailed ? t.invite.sent : t.invite.mailFailed;
    else await sendMail({ to: email, ...buildAccountMail({ kind: "added", url: `${siteUrl()}/login`, strings: mail.strings, hotel: hotel.name, role: roleLabel }) });
  } else {
    const error = await addMember();
    if (error) fail("team", /No registered user/i.test(error.message) ? t.invite.mailOff : toSafeErrorMessage(new Error(error.message)));
  }
  revalidateSettings();
  redirect(`${path}?section=team&message=${encodeURIComponent(notice)}`);
}

export async function updateMemberRoleAction(formData: FormData) {
  const { user, hotel } = await hotelId("team");
  if (!(await ensureOwner(hotel.id, user.id))) fail("team", "Only owners can manage team roles.");
  const parsed = memberRoleSchema.safeParse({ member_id: f(formData,"member_id"), role: f(formData,"role") });
  if (!parsed.success) fail("team", "Invalid member role.");
  const supabase = await createClient();
  // Member-role changes flow through the controlled RPCs (no direct table write):
  // they enforce the hierarchy, the last-owner invariant and write an audit row.
  // Promotion to owner is a deliberate ownership transfer, not a generic edit.
  const rpc =
    parsed.data!.role === "owner"
      ? (supabase as any).rpc("transfer_hotel_ownership", { p_hotel_id: hotel.id, p_new_owner_member_id: parsed.data!.member_id, p_demote_previous: false })
      : (supabase as any).rpc("set_hotel_member_role", { p_hotel_id: hotel.id, p_member_id: parsed.data!.member_id, p_new_role: parsed.data!.role });
  const { error } = await rpc;
  if (error) fail("team", toSafeErrorMessage(new Error(error.message ?? "")));
  revalidateSettings(); redirect(ok("team"));
}
export async function removeMemberAction(formData: FormData) {
  const { user, hotel } = await hotelId("team");
  if (!(await ensureOwner(hotel.id, user.id))) fail("team", "Only owners can remove team members.");
  const parsed = memberRemoveSchema.safeParse({ member_id: f(formData,"member_id") });
  if (!parsed.success) fail("team", "Invalid member.");
  const supabase = await createClient();
  const { error } = await (supabase as any).rpc("remove_hotel_member", { p_hotel_id: hotel.id, p_member_id: parsed.data!.member_id });
  if (error) fail("team", toSafeErrorMessage(new Error(error.message ?? "")));
  revalidateSettings(); redirect(ok("team"));
}

type DefinitionSection = "board-types" | "rate-types" | "departments" | "department-groups" | "revenue-codes" | "products" | "agencies" | "channels" | "markets" | "segment-groups" | "segments" | "source-codes" | "reasons" | "cancellation-rules";
const definitionPaths = ["/settings"];
function revalidateDefinitions() { definitionPaths.forEach((p) => revalidatePath(p)); revalidatePath("/reservations"); revalidatePath("/invoices"); }
// Checkbox-style keys are read as present/absent; everything else is trimmed text.
const BOOLEAN_DEFINITION_KEYS = new Set(["is_active", "is_default", "posts_to_folio", "mobile_pos_active", "digital_pos_active", "printer_service", "cloud_printer", "document_number_required", "spa_active", "golf_active", "accommodation_tax", "discount_allowed"]);
function valuesFor(formData: FormData, keys: string[]) { return Object.fromEntries(keys.map((key) => [key, BOOLEAN_DEFINITION_KEYS.has(key) ? (formData.get(key) ?? false) : f(formData, key)])); }
async function insertDefinition(table: string, section: DefinitionSection, data: Record<string, unknown>) { await hotelId(section, data.hotel_id); const supabase = await createClient(); const { error } = await (supabase.from(table as never) as any).insert(data); if (error) fail(section, describeDbError(error, "Could not add definition.")); revalidateDefinitions(); redirect(ok(section)); }
async function updateDefinition(table: string, section: DefinitionSection, id: string, hotel_id: string, data: Record<string, unknown>) { await hotelId(section, hotel_id); const supabase = await createClient(); const { error } = await (supabase.from(table as never) as any).update(data).eq("id", id).eq("hotel_id", hotel_id); if (error) fail(section, describeDbError(error, "Could not update definition.")); revalidateDefinitions(); redirect(ok(section)); }
async function deleteOrDeactivateDefinition(table: string, section: DefinitionSection, id: string, hotel_id: string) { await hotelId(section, hotel_id); const supabase = await createClient(); const q = (supabase.from(table as never) as any); const { error } = await q.delete().eq("id", id).eq("hotel_id", hotel_id); if (error) { const { error: updateError } = await q.update({ is_active: false }).eq("id", id).eq("hotel_id", hotel_id); if (updateError) fail(section, describeDbError(error, "Could not delete or deactivate definition.")); } revalidateDefinitions(); redirect(ok(section)); }

// ── Settings → shared mutation service adapter ──
// Registry-entity definition writes go through the SAME authoritative service
// (server/reference-management/service.ts) the contextual editors use. Settings
// keeps its redirect UI; only the mutation is shared. The service derives the
// hotel from the session (client hotel_id is ignored) and enforces the
// owner/manager management policy, so front_office/accounting/etc. can no longer
// author master definitions from Settings either.
function readServiceValues(formData: FormData, entityKey: ReferenceEntityKey): ReferenceValues {
  return Object.fromEntries(
    editableColumns(entityKey).map((key) => [key, BOOLEAN_DEFINITION_KEYS.has(key) ? Boolean(formData.get(key)) : f(formData, key)]),
  );
}
function mapServiceMessage(result: Extract<ReferenceMutationResult, { ok: false }>): string {
  switch (result.code) {
    case "duplicate": return "A record with these values already exists.";
    case "permission": return "Only owners and managers can manage these definitions.";
    case "cross_hotel": return "This record belongs to another hotel.";
    case "not_found": return "This record no longer exists.";
    case "conflict": return "This record is still referenced by other data.";
    case "validation": return result.message || "Please check the fields.";
    default: return "Could not save the definition.";
  }
}
async function runSettingsDefinition(entityKey: ReferenceEntityKey, section: DefinitionSection | "billing" | "payment-methods", mode: "create" | "update", formData: FormData): Promise<never> {
  await hotelId(section);
  const values = readServiceValues(formData, entityKey);
  const id = mode === "update" ? f(formData, "id") : undefined;
  const result = await runDefinitionMutation(entityKey, mode, values, id);
  if (!result.ok) fail(section as DefinitionSection, mapServiceMessage(result));
  revalidateDefinitions();
  redirect(ok(section as DefinitionSection));
}

export async function createBoardTypeAction(formData: FormData) { return runSettingsDefinition("board_type", "board-types", "create", formData); }
export async function updateBoardTypeAction(formData: FormData) { return runSettingsDefinition("board_type", "board-types", "update", formData); }
export async function deleteBoardTypeAction(formData: FormData) { await requireUser(); await deleteOrDeactivateDefinition("board_types", "board-types", f(formData,"id"), f(formData,"hotel_id")); }

export async function createRateTypeAction(formData: FormData) { return runSettingsDefinition("rate_type", "rate-types", "create", formData); }
export async function updateRateTypeAction(formData: FormData) { return runSettingsDefinition("rate_type", "rate-types", "update", formData); }
export async function deleteRateTypeAction(formData: FormData) { await requireUser(); await deleteOrDeactivateDefinition("rate_types", "rate-types", f(formData,"id"), f(formData,"hotel_id")); }

export async function createDepartmentAction(formData: FormData) { return runSettingsDefinition("department", "departments", "create", formData); }
export async function updateDepartmentAction(formData: FormData) { return runSettingsDefinition("department", "departments", "update", formData); }
export async function deleteDepartmentAction(formData: FormData) { await requireUser(); await deleteOrDeactivateDefinition("departments", "departments", f(formData,"id"), f(formData,"hotel_id")); }

export async function createDepartmentGroupAction(formData: FormData) { return runSettingsDefinition("department_group", "department-groups", "create", formData); }
export async function updateDepartmentGroupAction(formData: FormData) { return runSettingsDefinition("department_group", "department-groups", "update", formData); }
export async function deleteDepartmentGroupAction(formData: FormData) { await requireUser(); await deleteOrDeactivateDefinition("department_groups", "department-groups", f(formData,"id"), f(formData,"hotel_id")); }

export async function createRevenueCodeAction(formData: FormData) { return runSettingsDefinition("revenue_code", "revenue-codes", "create", formData); }
export async function updateRevenueCodeAction(formData: FormData) { return runSettingsDefinition("revenue_code", "revenue-codes", "update", formData); }
export async function deleteRevenueCodeAction(formData: FormData) { await requireUser(); await deleteOrDeactivateDefinition("revenue_codes", "revenue-codes", f(formData,"id"), f(formData,"hotel_id")); }

export async function createDefinitionProductAction(formData: FormData) { await requireUser(); const parsed = definitionProductSchema.safeParse(valuesFor(formData, ["hotel_id","code","name","department_id","revenue_code_id","tax_rate_id","price_gross_cents","unit","is_active","description"])); if (!parsed.success) fail("products", parsed.error.issues[0]?.message ?? "Invalid product."); await insertDefinition("products", "products", { ...parsed.data!, unit_price_gross_cents: parsed.data!.price_gross_cents, kind: "extra" }); }
export async function updateDefinitionProductAction(formData: FormData) { await requireUser(); const parsed = updateDefinitionProductSchema.safeParse(valuesFor(formData, ["id","hotel_id","code","name","department_id","revenue_code_id","tax_rate_id","price_gross_cents","unit","is_active","description"])); if (!parsed.success) fail("products", parsed.error.issues[0]?.message ?? "Invalid product."); const { id, hotel_id, ...data } = parsed.data!; await updateDefinition("products", "products", id, hotel_id, { ...data, unit_price_gross_cents: data.price_gross_cents }); }

export async function createAgencyAction(formData: FormData) { return runSettingsDefinition("agency", "agencies", "create", formData); }
export async function updateAgencyAction(formData: FormData) { return runSettingsDefinition("agency", "agencies", "update", formData); }
export async function deleteAgencyAction(formData: FormData) { await requireUser(); await deleteOrDeactivateDefinition("agencies", "agencies", f(formData,"id"), f(formData,"hotel_id")); }

export async function createChannelAction(formData: FormData) { return runSettingsDefinition("channel", "channels", "create", formData); }
export async function updateChannelAction(formData: FormData) { return runSettingsDefinition("channel", "channels", "update", formData); }
export async function deleteChannelAction(formData: FormData) { await requireUser(); await deleteOrDeactivateDefinition("channels", "channels", f(formData,"id"), f(formData,"hotel_id")); }

// ── Reservation classification & rules ──
export async function createMarketAction(formData: FormData) { return runSettingsDefinition("market", "markets", "create", formData); }
export async function updateMarketAction(formData: FormData) { return runSettingsDefinition("market", "markets", "update", formData); }
export async function deleteMarketAction(formData: FormData) { await requireUser(); await deleteOrDeactivateDefinition("markets", "markets", f(formData,"id"), f(formData,"hotel_id")); }

export async function createSegmentGroupAction(formData: FormData) { return runSettingsDefinition("segment_group", "segment-groups", "create", formData); }
export async function updateSegmentGroupAction(formData: FormData) { return runSettingsDefinition("segment_group", "segment-groups", "update", formData); }
export async function deleteSegmentGroupAction(formData: FormData) { await requireUser(); await deleteOrDeactivateDefinition("segment_groups", "segment-groups", f(formData,"id"), f(formData,"hotel_id")); }

export async function createSegmentAction(formData: FormData) { return runSettingsDefinition("segment", "segments", "create", formData); }
export async function updateSegmentAction(formData: FormData) { return runSettingsDefinition("segment", "segments", "update", formData); }
export async function deleteSegmentAction(formData: FormData) { await requireUser(); await deleteOrDeactivateDefinition("segments", "segments", f(formData,"id"), f(formData,"hotel_id")); }

export async function createSourceCodeAction(formData: FormData) { return runSettingsDefinition("source_code", "source-codes", "create", formData); }
export async function updateSourceCodeAction(formData: FormData) { return runSettingsDefinition("source_code", "source-codes", "update", formData); }
export async function deleteSourceCodeAction(formData: FormData) { await requireUser(); await deleteOrDeactivateDefinition("source_codes", "source-codes", f(formData,"id"), f(formData,"hotel_id")); }

export async function createReasonAction(formData: FormData) { return runSettingsDefinition("reason", "reasons", "create", formData); }
export async function updateReasonAction(formData: FormData) { return runSettingsDefinition("reason", "reasons", "update", formData); }
export async function deleteReasonAction(formData: FormData) { await requireUser(); await deleteOrDeactivateDefinition("reasons", "reasons", f(formData,"id"), f(formData,"hotel_id")); }

export async function createCancellationRuleAction(formData: FormData) { return runSettingsDefinition("cancellation_rule", "cancellation-rules", "create", formData); }
export async function updateCancellationRuleAction(formData: FormData) { return runSettingsDefinition("cancellation_rule", "cancellation-rules", "update", formData); }
export async function deleteCancellationRuleAction(formData: FormData) { await requireUser(); await deleteOrDeactivateDefinition("cancellation_rules", "cancellation-rules", f(formData,"id"), f(formData,"hotel_id")); }
