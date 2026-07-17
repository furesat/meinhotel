/* eslint-disable @typescript-eslint/no-explicit-any */
// Single source of truth for turning a public booking *slug* into a hotel row.
//
// Tenant safety: the public booking page, the booking action and the Google
// ARI feed all resolve the hotel ONLY from the slug (a UUID or the hotel's
// configured subdomain). The client never supplies a hotel id — so a
// manipulated tenant identifier cannot reach another hotel's data.

export const BOOKING_HOTEL_COLUMNS = "id, name, currency, timezone, settings, contact_email" as const;

export type ResolvedBookingHotel = {
  id: string;
  name: string;
  currency: string;
  timezone: string;
  settings: unknown;
  contact_email: string | null;
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Resolve the hotel a public booking slug points at. A slug that looks like a
 * UUID is matched on the hotel id; otherwise it is matched on the hotel's
 * `hotelDefinition.profile.subdomain` setting. Returns null when nothing
 * matches.
 *
 * Ambiguity is rejected, not resolved: if two hotels share the same subdomain
 * (a misconfiguration) we return null instead of silently picking the first
 * match, so a booking can never be routed to the wrong tenant. There is
 * intentionally no way to pass a hotel id in directly.
 */
export async function resolveBookingHotel(
  db: any,
  slug: string,
): Promise<ResolvedBookingHotel | null> {
  if (UUID_RE.test(slug)) {
    const { data } = await db
      .from("hotels")
      .select(BOOKING_HOTEL_COLUMNS)
      .eq("id", slug)
      .maybeSingle();
    if (data) return data as ResolvedBookingHotel;
  }
  // Fetch up to two so a duplicate subdomain is detectable and rejected.
  const { data } = await db
    .from("hotels")
    .select(BOOKING_HOTEL_COLUMNS)
    .eq("settings->hotelDefinition->profile->>subdomain", slug)
    .limit(2);
  const rows = (data ?? []) as ResolvedBookingHotel[];
  if (rows.length !== 1) return null; // 0 = not found, >1 = ambiguous → reject
  return rows[0];
}
