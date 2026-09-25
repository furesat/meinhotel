/* eslint-disable @typescript-eslint/no-explicit-any */
import "server-only";

export type MemberDirectoryEntry = { user_id: string; role: string; email: string };

/** Hotel members with their login e-mail (hotel_member_directory RPC); [] before the migration. */
export async function loadMemberDirectory(supabase: any, hotelId: string): Promise<MemberDirectoryEntry[]> {
  const { data, error } = await supabase.rpc("hotel_member_directory", { p_hotel_id: hotelId });
  if (error) return [];
  return ((data ?? []) as any[]).map((m) => ({ user_id: m.user_id, role: m.role, email: m.email ?? "" }));
}
