import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import type { Database } from "@/types/database";

type HotelRow = Database["public"]["Tables"]["hotels"]["Row"];

export async function requireUser() {
  const supabase = await createClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  if (error || !user) {
    redirect("/login");
  }

  return user;
}

export async function getCurrentHotel(userId?: string): Promise<HotelRow | null> {
  const supabase = await createClient();
  const resolvedUserId = userId ?? (await requireUser()).id;

  const { data, error } = await supabase
    .from("hotel_members")
    .select("role, hotels(*)")
    .eq("user_id", resolvedUserId)
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();

  if (error || !data) {
    return null;
  }

  const hotel = (data as unknown as { hotels: HotelRow | null }).hotels;
  return hotel ?? null;
}
