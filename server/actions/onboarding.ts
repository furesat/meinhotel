"use server";

import { revalidatePath } from "next/cache";
import { getCurrentHotel, requireUser } from "@/lib/auth";
import { requireHotelPermission } from "@/lib/auth/require-permission";
import { createClient } from "@/lib/supabase/server";

/** Hide the setup list for good (e.g. a municipality without city tax). */
export async function hideSetupChecklistAction() {
  const user = await requireUser();
  const hotel = await getCurrentHotel(user.id);
  if (!hotel) return;
  await requireHotelPermission(hotel.id, "view_profile.hotel_manage");
  const settings = hotel.settings && typeof hotel.settings === "object" && !Array.isArray(hotel.settings) ? hotel.settings : {};
  const supabase = await createClient();
  const { error } = await supabase.from("hotels").update({ settings: { ...settings, setupListHidden: true } }).eq("id", hotel.id);
  if (error) console.error("onboarding:hide-failed", { hotelId: hotel.id, message: error.message });
  revalidatePath("/dashboard");
}
