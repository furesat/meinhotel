"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { roomCategorySchema, updateRoomCategorySchema } from "@/lib/validations/phase2";
import { actionError, describeDbError, formString } from "@/server/actions/helpers";

const path = "/rooms/categories";

function values(formData: FormData) {
  return {
    id: formString(formData, "id"),
    hotel_id: formString(formData, "hotel_id"),
    name: formString(formData, "name"),
    code: formString(formData, "code"),
    max_occupancy: formString(formData, "max_occupancy") || "2",
    base_price_cents: formString(formData, "base_price_cents") || null,
    description: formString(formData, "description"),
  };
}

export async function createRoomCategoryAction(formData: FormData) {
  await requireUser();
  const parsed = roomCategorySchema.safeParse(values(formData));
  if (!parsed.success) actionError(path, parsed.error.issues[0]?.message ?? "Invalid category data.");
  const supabase = await createClient();
  const { error } = await supabase.from("room_categories").insert(parsed.data);
  if (error) actionError(path, error.message);
  revalidatePath(path);
  redirect(path);
}

export async function updateRoomCategoryAction(formData: FormData) {
  await requireUser();
  const parsed = updateRoomCategorySchema.safeParse(values(formData));
  if (!parsed.success) actionError(path, parsed.error.issues[0]?.message ?? "Invalid category data.");
  const { id, ...data } = parsed.data;
  const supabase = await createClient();
  const { error } = await supabase.from("room_categories").update(data).eq("id", id).eq("hotel_id", data.hotel_id);
  if (error) actionError(path, error.message);
  revalidatePath(path);
  redirect(path);
}

export async function deleteRoomCategoryAction(formData: FormData) {
  await requireUser();
  const id = formString(formData, "id");
  const hotelId = formString(formData, "hotel_id");
  const parsed = updateRoomCategorySchema.pick({ id: true, hotel_id: true }).safeParse({ id, hotel_id: hotelId });
  if (!parsed.success) actionError(path, "Invalid category id.");
  const supabase = await createClient();
  const { error } = await supabase.from("room_categories").delete().eq("id", id).eq("hotel_id", hotelId);
  if (error) actionError(path, describeDbError(error, "Could not delete this category."));
  revalidatePath(path);
}
