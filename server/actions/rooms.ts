/* eslint-disable @typescript-eslint/no-explicit-any */
"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { z } from "zod";
import { roomSchema, updateRoomSchema } from "@/lib/validations/phase2";
import { housekeepingStatuses } from "@/types/domain";
import { actionError, describeDbError, formString } from "@/server/actions/helpers";
import { toSafeErrorMessage } from "@/lib/app-errors";
import { getAppLanguage, type AppLanguage } from "@/lib/i18n";

const path = "/settings";
const sectionPath = "/settings?section=rooms";

const ui = {
  de: {
    invalidRoom: "Die Zimmerdaten sind ungültig.",
    invalidRoomId: "Die Zimmer-ID ist ungültig.",
    historyFailed: "Die Reservierungshistorie des Zimmers konnte nicht geprüft werden.",
    hasHistory: "Dieses Zimmer hat Reservierungshistorie. Deaktivieren Sie es, anstatt es zu löschen.",
    deleteFailed: "Das Zimmer konnte nicht gelöscht werden.",
    invalidHousekeeping: "Der Housekeeping-Status ist ungültig.",
    saveFailed: "Die Zimmerdaten konnten nicht gespeichert werden.",
  },
  tr: {
    invalidRoom: "Oda bilgileri geçersiz.",
    invalidRoomId: "Oda kimliği geçersiz.",
    historyFailed: "Odanın rezervasyon geçmişi kontrol edilemedi.",
    hasHistory: "Bu odanın rezervasyon geçmişi var. Silmek yerine devre dışı bırakın.",
    deleteFailed: "Oda silinemedi.",
    invalidHousekeeping: "Housekeeping durumu geçersiz.",
    saveFailed: "Oda bilgileri kaydedilemedi.",
  },
  en: {
    invalidRoom: "The room details are invalid.",
    invalidRoomId: "The room ID is invalid.",
    historyFailed: "The room's reservation history could not be checked.",
    hasHistory: "This room has reservation history. Deactivate it instead of deleting it.",
    deleteFailed: "The room could not be deleted.",
    invalidHousekeeping: "The housekeeping status is invalid.",
    saveFailed: "The room details could not be saved.",
  },
} satisfies Record<AppLanguage, Record<string, string>>;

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
  const lang = await getAppLanguage();
  await requireUser();
  const parsed = roomSchema.safeParse(values(formData));
  if (!parsed.success) actionError(path, ui[lang].invalidRoom);
  const supabase = await createClient();
  const { error } = await supabase.from("rooms").insert(parsed.data);
  if (error) actionError(path, describeDbError(error, ui[lang].saveFailed, lang));
  revalidatePath("/settings");
  revalidatePath("/reception");
  revalidatePath("/room-rack");
  redirect(sectionPath);
}

export async function updateRoomAction(formData: FormData) {
  const lang = await getAppLanguage();
  await requireUser();
  const parsed = updateRoomSchema.safeParse(values(formData));
  if (!parsed.success) actionError(path, ui[lang].invalidRoom);
  const { id, ...data } = parsed.data;
  const supabase = await createClient();
  const { error } = await supabase.from("rooms").update(data).eq("id", id).eq("hotel_id", data.hotel_id);
  if (error) actionError(path, describeDbError(error, ui[lang].saveFailed, lang));
  revalidatePath("/settings");
  revalidatePath("/reception");
  revalidatePath("/room-rack");
  redirect(sectionPath);
}

export async function deleteRoomAction(formData: FormData) {
  const lang = await getAppLanguage();
  await requireUser();
  const id = formString(formData, "id");
  const hotelId = formString(formData, "hotel_id");
  const parsed = updateRoomSchema.pick({ id: true, hotel_id: true }).safeParse({ id, hotel_id: hotelId });
  if (!parsed.success) actionError(path, ui[lang].invalidRoomId);
  const supabase = await createClient();
  const { data: history, error: historyError } = await supabase.from("reservations").select("id").eq("room_id", id).eq("hotel_id", hotelId).limit(1);
  if (historyError) actionError(path, describeDbError(historyError, ui[lang].historyFailed, lang));
  if (history?.length) actionError(path, ui[lang].hasHistory);
  const { error } = await supabase.from("rooms").delete().eq("id", id).eq("hotel_id", hotelId);
  if (error) actionError(path, describeDbError(error, ui[lang].deleteFailed, lang));
  revalidatePath("/settings");
  revalidatePath("/reception");
  revalidatePath("/room-rack");
  redirect(sectionPath);
}

export async function updateRoomHousekeepingStatusAction(formData: FormData) {
  const lang = await getAppLanguage();
  await requireUser();
  const id = formString(formData, "id");
  const hotelId = formString(formData, "hotel_id");
  const housekeepingStatus = formString(formData, "housekeeping_status");
  const parsed = z.object({ id: z.string().uuid(), hotel_id: z.string().uuid(), housekeeping_status: z.enum(housekeepingStatuses) }).safeParse({
    id,
    hotel_id: hotelId,
    housekeeping_status: housekeepingStatus,
  });
  if (!parsed.success) actionError("/room-rack", ui[lang].invalidHousekeeping);
  const supabase = await createClient();
  const { error } = await (supabase as any).rpc("set_room_housekeeping_status", {
    p_hotel_id: parsed.data.hotel_id,
    p_room_id: parsed.data.id,
    p_status: parsed.data.housekeeping_status,
  });
  if (error) actionError("/room-rack", toSafeErrorMessage(new Error(error.message ?? ""), lang));
  revalidatePath("/room-rack");
  revalidatePath("/settings");
  revalidatePath("/reception");
  revalidatePath("/housekeeping");
  revalidatePath("/dashboard");
}
