"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getCurrentMembership, requireUser } from "@/lib/auth";
import { hasPermission, type HotelPermission } from "@/lib/auth/permissions";
import { appErrorMessage } from "@/lib/app-errors";
import { getAppLanguage } from "@/lib/i18n";
import { createClient } from "@/lib/supabase/server";
import { guestSchema, updateGuestSchema } from "@/lib/validations/phase2";
import { actionError, describeDbError, formString, safeRedirectPath } from "@/server/actions/helpers";
import { findGuestDuplicateError, readGuestDuplicateChecks } from "@/lib/guests/duplicates";

const path = "/guests";

async function authorizeGuest(hotelId: string, permission: HotelPermission, errorPath: string) {
  const user = await requireUser();
  const membership = await getCurrentMembership(user.id);
  const language = await getAppLanguage();
  if (!membership || membership.hotel.id !== hotelId) actionError(errorPath, appErrorMessage("permission_denied", language));
  if (!hasPermission(membership?.role, permission)) actionError(errorPath, appErrorMessage("role_not_allowed", language));
}

// Duplicate control (Settings → Guest → gDupPhone/gDupEmail/gDupPassport):
// returns the blocking message when the hotel forbids a second guest with the
// same phone / e-mail / ID number, or null when the write may proceed.
async function guestDuplicateError(
  hotelId: string,
  guest: { email?: string | null; phone?: string | null; document_number?: string | null },
  excludeGuestId?: string,
): Promise<string | null> {
  const supabase = await createClient();
  const { data: hotel, error } = await supabase.from("hotels").select("settings").eq("id", hotelId).maybeSingle();
  if (error || !hotel) return appErrorMessage("permission_denied", await getAppLanguage());
  return findGuestDuplicateError(
    supabase,
    hotelId,
    readGuestDuplicateChecks(hotel?.settings),
    { email: guest.email, phone: guest.phone, documentNumber: guest.document_number },
    excludeGuestId,
  );
}

function values(formData: FormData) {
  return {
    id: formString(formData, "id"),
    hotel_id: formString(formData, "hotel_id"),
    first_name: formString(formData, "first_name"),
    last_name: formString(formData, "last_name"),
    gender: formString(formData, "gender"),
    language: formString(formData, "language"),
    vip: formString(formData, "vip"),
    blacklist: formString(formData, "blacklist"),
    marketing_consent: formString(formData, "marketing_consent"),
    secondary_phone: formString(formData, "secondary_phone"),
    document_type: formString(formData, "document_type"),
    document_number: formString(formData, "document_number"),
    document_issued_by: formString(formData, "document_issued_by"),
    document_expiry_date: formString(formData, "document_expiry_date"),
    place_of_birth: formString(formData, "place_of_birth"),
    company_name: formString(formData, "company_name"),
    tax_id: formString(formData, "tax_id"),
    billing_address: formString(formData, "billing_address"),
    room_preference: formString(formData, "room_preference"),
    bed_preference: formString(formData, "bed_preference"),
    smoking_preference: formString(formData, "smoking_preference"),
    allergy_notes: formString(formData, "allergy_notes"),
    special_requests: formString(formData, "special_requests"),
    internal_warning: formString(formData, "internal_warning"),
    email: formString(formData, "email"),
    phone: formString(formData, "phone"),
    address_line: formString(formData, "address_line"),
    city: formString(formData, "city"),
    zip: formString(formData, "zip"),
    country: formString(formData, "country"),
    date_of_birth: formString(formData, "date_of_birth"),
    nationality: formString(formData, "nationality"),
    notes: formString(formData, "notes"),
  };
}

export async function createGuestAction(formData: FormData) {
  await requireUser();
  const parsed = guestSchema.safeParse(values(formData));
  if (!parsed.success) actionError(path, parsed.error.issues[0]?.message ?? "Invalid guest data.");
  await authorizeGuest(parsed.data.hotel_id, "reservation.create", path);
  const dupError = await guestDuplicateError(parsed.data.hotel_id, parsed.data);
  if (dupError) actionError(path, dupError);
  const supabase = await createClient();
  const { error } = await supabase.from("guests").insert(parsed.data);
  if (error) actionError(path, error.message);
  revalidatePath(path);
  revalidatePath("/reservations");
  revalidatePath("/dashboard");
  redirect(path);
}

export async function updateGuestAction(formData: FormData) {
  await requireUser();
  const parsed = updateGuestSchema.safeParse(values(formData));
  if (!parsed.success) actionError(path, parsed.error.issues[0]?.message ?? "Invalid guest data.");
  const { id, ...data } = parsed.data;
  await authorizeGuest(data.hotel_id, "reservation.edit", path);
  const dupError = await guestDuplicateError(data.hotel_id, data, id);
  if (dupError) actionError(path, dupError);
  const supabase = await createClient();
  const { error } = await supabase.from("guests").update(data).eq("id", id).eq("hotel_id", data.hotel_id);
  if (error) actionError(path, error.message);
  revalidatePath(path);
  revalidatePath("/reservations");
  revalidatePath("/dashboard");
  redirect(path);
}

export async function deleteGuestAction(formData: FormData) {
  await requireUser();
  const id = formString(formData, "id");
  const hotelId = formString(formData, "hotel_id");
  const parsed = updateGuestSchema.pick({ id: true, hotel_id: true }).safeParse({ id, hotel_id: hotelId });
  if (!parsed.success) actionError(path, "Invalid guest id.");
  await authorizeGuest(hotelId, "reservation.hard_delete", path);
  const supabase = await createClient();
  const { error } = await supabase.from("guests").delete().eq("id", id).eq("hotel_id", hotelId);
  if (error) actionError(path, describeDbError(error, "Could not delete this guest."));
  revalidatePath(path);
  redirect(path);
}

/** Erasure request (Art. 17 GDPR). What must stay by law is decided in the database function. */
export async function eraseGuestDataAction(formData: FormData) {
  const id = formString(formData, "id");
  const hotelId = formString(formData, "hotel_id");
  const parsed = updateGuestSchema.pick({ id: true, hotel_id: true }).safeParse({ id, hotel_id: hotelId });
  if (!parsed.success) actionError(path, appErrorMessage("permission_denied", await getAppLanguage()));
  await authorizeGuest(parsed.data.hotel_id, "guest.privacy", path);
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("erase_guest_data" as never, { p_guest_id: parsed.data.id } as never);
  if (error) console.error("erase_guest_data failed", error.code);
  const notice = error ? (error.message === "guest_has_open_stay" ? "openStay" : "failed") : data === "anonymized" ? "anonymized" : "reduced";
  revalidatePath(path);
  revalidatePath("/reservations");
  redirect(`${path}?selected=${parsed.data.id}&privacy=${notice}`);
}

export async function createGuestFromReservationAction(formData: FormData) {
  await requireUser();
  const parsed = guestSchema.safeParse(values(formData));
  const redirectTo = safeRedirectPath(formString(formData, "redirect_to"), "/reservations?selected=new");
  if (!parsed.success) actionError(redirectTo, parsed.error.issues[0]?.message ?? "Invalid guest data.");
  await authorizeGuest(parsed.data.hotel_id, "reservation.create", redirectTo);
  const dupError = await guestDuplicateError(parsed.data.hotel_id, parsed.data);
  if (dupError) actionError(redirectTo, dupError);
  const supabase = await createClient();
  const { data, error } = await supabase.from("guests").insert(parsed.data).select("id").single();
  if (error) actionError(redirectTo, error.message);
  revalidatePath("/guests");
  revalidatePath("/reservations");
  redirect(`${redirectTo}&guest=${data.id}`);
}
