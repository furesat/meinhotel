/* eslint-disable @typescript-eslint/no-explicit-any */
"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { z } from "zod";
import { roomSchema, updateRoomSchema } from "@/lib/validations/phase2";
import { housekeepingStatuses } from "@/types/domain";
import { actionError, describeDbError, formString, requireFormPermission } from "@/server/actions/helpers";
import { toSafeErrorMessage } from "@/lib/app-errors";

const path = "/settings";
const sectionPath = "/settings?section=rooms";

function values(formData: FormData) {
  return {
    id: formString(formData, "id"),
    hotel_id: formString(formData, "hotel_id"),
    category_id: formString(formData, "category_id"),
    number: formString(formData, "number"),
    floor: formString(formData, "floor"),
    notes: formString(formData, "notes"),
    is_active: formData.get("is_active") ?? false,
  };
}

export async function createRoomAction(formData: FormData) {
  await requireFormPermission("view_profile.hotel_manage", path, formString(formData, "hotel_id"));
  const parsed = roomSchema.safeParse(values(formData));
  if (!parsed.success) actionError(path, parsed.error.issues[0]?.message ?? "Invalid room data.");
  const supabase = await createClient();
  const { error } = await supabase.from("rooms").insert(parsed.data);
  if (error) actionError(path, error.message);
  revalidatePath("/settings");
  revalidatePath("/reception");
  revalidatePath("/room-rack");
  redirect(sectionPath);
}

export async function updateRoomAction(formData: FormData) {
  await requireFormPermission("view_profile.hotel_manage", path, formString(formData, "hotel_id"));
  const parsed = updateRoomSchema.safeParse(values(formData));
  if (!parsed.success) actionError(path, parsed.error.issues[0]?.message ?? "Invalid room data.");
  const { id, ...data } = parsed.data;
  const supabase = await createClient();
  const { error } = await supabase.from("rooms").update(data).eq("id", id).eq("hotel_id", data.hotel_id);
  if (error) actionError(path, error.message);
  revalidatePath("/settings");
  revalidatePath("/reception");
  revalidatePath("/room-rack");
  redirect(sectionPath);
}

export async function deleteRoomAction(formData: FormData) {
  await requireFormPermission("view_profile.hotel_manage", path, formString(formData, "hotel_id"));
  const id = formString(formData, "id");
  const hotelId = formString(formData, "hotel_id");
  const parsed = updateRoomSchema.pick({ id: true, hotel_id: true }).safeParse({ id, hotel_id: hotelId });
  if (!parsed.success) actionError(path, "Invalid room id.");
  const supabase = await createClient();
  const { data: history, error: historyError } = await supabase.from("reservations").select("id").eq("room_id", id).eq("hotel_id", hotelId).limit(1);
  if (historyError) actionError(path, historyError.message);
  if (history?.length) actionError(path, "This room has reservation history. Deactivate it instead of deleting it.");
  const { error } = await supabase.from("rooms").delete().eq("id", id).eq("hotel_id", hotelId);
  if (error) actionError(path, describeDbError(error, "Could not delete this room."));
  revalidatePath("/settings");
  revalidatePath("/reception");
  revalidatePath("/room-rack");
  redirect(sectionPath);
}

export async function updateRoomHousekeepingStatusAction(formData: FormData) {
  await requireFormPermission("room.update_housekeeping", path, formString(formData, "hotel_id"));
  const id = formString(formData, "id");
  const hotelId = formString(formData, "hotel_id");
  const housekeepingStatus = formString(formData, "housekeeping_status");
  const parsed = z.object({ id: z.string().uuid(), hotel_id: z.string().uuid(), housekeeping_status: z.enum(housekeepingStatuses) }).safeParse({
    id,
    hotel_id: hotelId,
    housekeeping_status: housekeepingStatus,
  });
  if (!parsed.success) actionError("/room-rack", parsed.error.issues[0]?.message ?? "Invalid housekeeping status.");
  const supabase = await createClient();
  // Column-safe housekeeping RPC (direct rooms UPDATE would allow editing
  // inventory fields; housekeeping may change only the status).
  const { error } = await (supabase as any).rpc("set_room_housekeeping_status", {
    p_hotel_id: parsed.data.hotel_id,
    p_room_id: parsed.data.id,
    p_status: parsed.data.housekeeping_status,
  });
  if (error) actionError("/room-rack", toSafeErrorMessage(new Error(error.message ?? "")));
  revalidatePath("/room-rack");
  revalidatePath("/settings");
  revalidatePath("/reception");
  revalidatePath("/housekeeping");
  revalidatePath("/dashboard");
}
