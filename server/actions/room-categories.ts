/* eslint-disable @typescript-eslint/no-explicit-any */
"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { roomCategorySchema, updateRoomCategorySchema } from "@/lib/validations/phase2";
import { actionError, describeDbError, formString, requireFormPermission } from "@/server/actions/helpers";

const path = "/settings";
const sectionPath = "/settings?section=categories";

function values(formData: FormData) {
  return {
    id: formString(formData, "id"),
    hotel_id: formString(formData, "hotel_id"),
    name: formString(formData, "name"),
    code: formString(formData, "code"),
    min_occupancy: formString(formData, "min_occupancy") || "1",
    max_occupancy: formString(formData, "max_occupancy") || "2",
    max_adults: formString(formData, "max_adults") || "2",
    max_children: formString(formData, "max_children") || "0",
    base_price_cents: formString(formData, "base_price_cents") || null,
    room_type_id: formString(formData, "room_type_id"),
    description: formString(formData, "description"),
    b2c_closed: formData.get("b2c_closed") ?? false,
    b2b_closed: formData.get("b2b_closed") ?? false,
    image_url: formString(formData, "image_url"),
  };
}

export async function createRoomCategoryAction(formData: FormData) {
  await requireFormPermission("view_profile.hotel_manage", path, formString(formData, "hotel_id"));
  const parsed = roomCategorySchema.safeParse(values(formData));
  if (!parsed.success) actionError(path, parsed.error.issues[0]?.message ?? "Invalid category data.");
  const supabase = await createClient();
  const { error } = await (supabase.from("room_categories") as any).insert(parsed.data);
  if (error) actionError(path, error.message);
  revalidatePath("/settings");
  redirect(sectionPath);
}

export async function updateRoomCategoryAction(formData: FormData) {
  await requireFormPermission("view_profile.hotel_manage", path, formString(formData, "hotel_id"));
  const parsed = updateRoomCategorySchema.safeParse(values(formData));
  if (!parsed.success) actionError(path, parsed.error.issues[0]?.message ?? "Invalid category data.");
  const { id, ...data } = parsed.data;
  const supabase = await createClient();
  const { error } = await (supabase.from("room_categories") as any).update(data).eq("id", id).eq("hotel_id", data.hotel_id);
  if (error) actionError(path, error.message);
  revalidatePath("/settings");
  redirect(sectionPath);
}

export async function deleteRoomCategoryAction(formData: FormData) {
  await requireFormPermission("view_profile.hotel_manage", path, formString(formData, "hotel_id"));
  const id = formString(formData, "id");
  const hotelId = formString(formData, "hotel_id");
  const parsed = updateRoomCategorySchema.pick({ id: true, hotel_id: true }).safeParse({ id, hotel_id: hotelId });
  if (!parsed.success) actionError(path, "Invalid category id.");
  const supabase = await createClient();
  const { count, error: countError } = await supabase.from("rooms").select("id", { count: "exact", head: true }).eq("category_id", id).eq("hotel_id", hotelId);
  if (countError) actionError(path, countError.message);
  if ((count ?? 0) > 0) actionError(path, `This category is used by ${count} room(s). Reassign or remove those rooms first.`);
  const { error } = await supabase.from("room_categories").delete().eq("id", id).eq("hotel_id", hotelId);
  if (error) actionError(path, describeDbError(error, "Could not delete this category."));
  revalidatePath("/settings");
  redirect(sectionPath);
}
