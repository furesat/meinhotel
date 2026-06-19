"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { roomSchema, updateRoomSchema } from "@/lib/validations/phase2";
import { actionError, describeDbError, formString } from "@/server/actions/helpers";

const path = "/rooms";

function values(formData: FormData) {
  return {
    id: formString(formData, "id"),
    hotel_id: formString(formData, "hotel_id"),
    category_id: formString(formData, "category_id"),
    number: formString(formData, "number"),
    floor: formString(formData, "floor"),
    housekeeping_status: formString(formData, "housekeeping_status") || "clean",
    notes: formString(formData, "notes"),
  };
}

export async function createRoomAction(formData: FormData) {
  await requireUser();
  const parsed = roomSchema.safeParse(values(formData));
  if (!parsed.success) actionError(path, parsed.error.issues[0]?.message ?? "Invalid room data.");
  const supabase = await createClient();
  const { error } = await supabase.from("rooms").insert(parsed.data);
  if (error) actionError(path, error.message);
  revalidatePath(path);
  redirect(path);
}

export async function updateRoomAction(formData: FormData) {
  await requireUser();
  const parsed = updateRoomSchema.safeParse(values(formData));
  if (!parsed.success) actionError(path, parsed.error.issues[0]?.message ?? "Invalid room data.");
  const { id, ...data } = parsed.data;
  const supabase = await createClient();
  const { error } = await supabase.from("rooms").update(data).eq("id", id).eq("hotel_id", data.hotel_id);
  if (error) actionError(path, error.message);
  revalidatePath(path);
  redirect(path);
}

export async function deleteRoomAction(formData: FormData) {
  await requireUser();
  const id = formString(formData, "id");
  const hotelId = formString(formData, "hotel_id");
  const parsed = updateRoomSchema.pick({ id: true, hotel_id: true }).safeParse({ id, hotel_id: hotelId });
  if (!parsed.success) actionError(path, "Invalid room id.");
  const supabase = await createClient();
  const { error } = await supabase.from("rooms").delete().eq("id", id).eq("hotel_id", hotelId);
  if (error) actionError(path, describeDbError(error, "Could not delete this room."));
  revalidatePath(path);
}

export async function updateRoomHousekeepingStatusAction(formData: FormData) {
  await requireUser();
  const id = formString(formData, "id");
  const hotelId = formString(formData, "hotel_id");
  const housekeepingStatus = formString(formData, "housekeeping_status");
  const parsed = updateRoomSchema.pick({ id: true, hotel_id: true, housekeeping_status: true }).safeParse({
    id,
    hotel_id: hotelId,
    housekeeping_status: housekeepingStatus,
  });
  if (!parsed.success) actionError("/room-rack", parsed.error.issues[0]?.message ?? "Invalid housekeeping status.");
  const supabase = await createClient();
  const { error } = await supabase
    .from("rooms")
    .update({ housekeeping_status: parsed.data.housekeeping_status })
    .eq("id", parsed.data.id)
    .eq("hotel_id", parsed.data.hotel_id);
  if (error) actionError("/room-rack", error.message);
  revalidatePath("/room-rack");
  revalidatePath("/rooms");
  revalidatePath("/calendar");
  revalidatePath("/housekeeping");
  revalidatePath("/dashboard");
}
