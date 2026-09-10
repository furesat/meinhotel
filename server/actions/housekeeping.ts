/* eslint-disable @typescript-eslint/no-explicit-any */
"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getCurrentHotel, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { housekeepingStatuses } from "@/types/domain";
import { actionError, formString } from "@/server/actions/helpers";
import { toSafeErrorMessage } from "@/lib/app-errors";
import { getAppLanguage, type AppLanguage } from "@/lib/i18n";

const path = "/housekeeping";

const ui = {
  de: {
    noHotel: "Legen Sie zuerst ein Hotel an.",
    invalid: "Die Housekeeping-Aktualisierung ist ungültig. Wählen Sie mindestens ein Zimmer und einen gültigen Status.",
  },
  tr: {
    noHotel: "Önce bir otel oluşturun.",
    invalid: "Housekeeping güncellemesi geçersiz. En az bir oda ve geçerli bir durum seçin.",
  },
  en: {
    noHotel: "Create a hotel first.",
    invalid: "The housekeeping update is invalid. Select at least one room and a valid status.",
  },
} satisfies Record<AppLanguage, Record<string, string>>;

const schema = z.object({
  room_ids: z.array(z.string().uuid()).min(1),
  status: z.enum(housekeepingStatuses),
});

function revalidateHousekeeping() {
  revalidatePath("/housekeeping");
  revalidatePath("/room-rack");
  revalidatePath("/rooms");
  revalidatePath("/reception");
  revalidatePath("/dashboard");
}

export async function setHousekeepingStatusAction(formData: FormData) {
  const lang = await getAppLanguage();
  const user = await requireUser();
  const hotel = await getCurrentHotel(user.id);
  if (!hotel) actionError(path, ui[lang].noHotel);

  const parsed = schema.safeParse({
    room_ids: formString(formData, "room_ids").split(",").map((value) => value.trim()).filter(Boolean),
    status: formString(formData, "status"),
  });
  if (!parsed.success) actionError(path, ui[lang].invalid);

  const supabase = await createClient();
  const { error } = await (supabase as any).rpc("set_rooms_housekeeping_status", {
    p_hotel_id: hotel.id,
    p_room_ids: parsed.data.room_ids,
    p_status: parsed.data.status,
  });
  if (error) actionError(path, toSafeErrorMessage(new Error(error.message ?? ""), lang));

  revalidateHousekeeping();
}
