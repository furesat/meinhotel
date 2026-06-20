"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getCurrentHotel, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { billingSettingsSchema, memberRemoveSchema, memberRoleSchema, operationalSettingsSchema, productSchema, propertySettingsSchema, taxRateSchema, updateProductSchema, updateTaxRateSchema } from "@/lib/validations/settings";
import { describeDbError, formString } from "@/server/actions/helpers";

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
function revalidateSettings() { revalidatePath(path); revalidatePath("/dashboard"); revalidatePath("/calendar"); revalidatePath("/room-rack"); revalidatePath("/reservations"); }

export async function updatePropertySettingsAction(formData: FormData) {
  const { hotel } = await hotelId("property");
  const parsed = propertySettingsSchema.safeParse(Object.fromEntries(["name","address_street","address_zip","address_city","country","contact_phone","contact_email","website","timezone","currency","default_language","checkin_time","checkout_time"].map((k) => [k, f(formData, k)])));
  if (!parsed.success) fail("property", parsed.error.issues[0]?.message ?? "Invalid property data.");
  const supabase = await createClient();
  const { error } = await supabase.from("hotels").update(parsed.data!).eq("id", hotel.id);
  if (error) fail("property", error.message);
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
  const { error } = await supabase.from("hotels").update({ settings: parsed.data! }).eq("id", hotel.id);
  if (error) fail("operations", error.message);
  revalidateSettings(); redirect(ok("operations"));
}

async function ensureOwner(hotel_id: string, user_id: string) {
  const supabase = await createClient();
  const { data } = await supabase.from("hotel_members").select("role").eq("hotel_id", hotel_id).eq("user_id", user_id).maybeSingle();
  return data?.role === "owner";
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
  const { error } = await supabase.from("hotel_members").update({ role: parsed.data!.role }).eq("id", parsed.data!.member_id).eq("hotel_id", hotel.id);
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
