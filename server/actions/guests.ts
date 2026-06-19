"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { guestSchema, updateGuestSchema } from "@/lib/validations/phase2";
import { actionError, describeDbError, formString } from "@/server/actions/helpers";

const path = "/guests";

function values(formData: FormData) {
  return {
    id: formString(formData, "id"),
    hotel_id: formString(formData, "hotel_id"),
    first_name: formString(formData, "first_name"),
    last_name: formString(formData, "last_name"),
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
  const supabase = await createClient();
  const { error } = await supabase.from("guests").insert(parsed.data);
  if (error) actionError(path, error.message);
  revalidatePath(path);
  redirect(path);
}

export async function updateGuestAction(formData: FormData) {
  await requireUser();
  const parsed = updateGuestSchema.safeParse(values(formData));
  if (!parsed.success) actionError(path, parsed.error.issues[0]?.message ?? "Invalid guest data.");
  const { id, ...data } = parsed.data;
  const supabase = await createClient();
  const { error } = await supabase.from("guests").update(data).eq("id", id).eq("hotel_id", data.hotel_id);
  if (error) actionError(path, error.message);
  revalidatePath(path);
  redirect(path);
}

export async function deleteGuestAction(formData: FormData) {
  await requireUser();
  const id = formString(formData, "id");
  const hotelId = formString(formData, "hotel_id");
  const parsed = updateGuestSchema.pick({ id: true, hotel_id: true }).safeParse({ id, hotel_id: hotelId });
  if (!parsed.success) actionError(path, "Invalid guest id.");
  const supabase = await createClient();
  const { error } = await supabase.from("guests").delete().eq("id", id).eq("hotel_id", hotelId);
  if (error) actionError(path, describeDbError(error, "Could not delete this guest."));
  revalidatePath(path);
  redirect(path);
}
