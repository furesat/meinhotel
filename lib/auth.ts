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
  const membership = await getCurrentMembership(userId);
  return membership?.hotel ?? null;
}

export type HotelMembership = { hotel: HotelRow; role: string };

/**
 * The user's current hotel AND their membership role in it. The role is read
 * only from `hotel_members` (never from user-editable auth metadata) and is the
 * value the UI passes into the shared command context so sensitive commands are
 * role-gated. The server re-derives it independently in `requireHotelPermission`
 * before every mutation — the client value is a display hint only.
 */
export async function getCurrentMembership(userId?: string): Promise<HotelMembership | null> {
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

  const row = data as unknown as { role: string | null; hotels: HotelRow | null };
  if (!row.hotels) return null;
  return { hotel: row.hotels, role: row.role ?? "" };
}
