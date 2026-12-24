/* eslint-disable @typescript-eslint/no-explicit-any */
import { fetchAllRows } from "@/lib/supabase/fetch-all";
import { addDays, type Occupancy } from "@/lib/vacation-rentals/portfolio";

export type VrProperty = {
  id: string;
  name: string;
  address_line: string | null;
  zip: string | null;
  city: string | null;
  municipality: string | null;
  country: string;
  registration_number: string | null;
  vienna_day_cap: boolean;
  city_tax_cents: number | null;
  check_in_time: string | null;
  check_out_time: string | null;
  arrival_instructions: string | null;
  access_code: string | null;
  wifi_name: string | null;
  wifi_password: string | null;
  owner_name: string | null;
  owner_email: string | null;
  owner_iban: string | null;
  commission_percent: number | null;
  cleaning_fee_cents: number | null;
  cleaner_user_id?: string | null;
  cleaning_contact?: string | null;
  code_reveal_hours?: number | null;
  city_tax_mode?: string | null;
  city_tax_percent?: number | string | null;
  deposit_cents?: number | null;
  deposit_before_code?: boolean | null;
  cleaning_email?: string | null;
  auto_checkin_days?: number | null;
  owner_statement_auto?: boolean | null;
  notes: string | null;
};

export type VrUnit = { id: string; number: string; categoryName: string | null; propertyId: string | null };
export type VrFeed = { id: string; room_id: string; label: string; url: string; last_synced_at: string | null; last_status: string | null; last_error: string | null; last_event_count: number | null };

/**
 * Everything the portfolio screen needs in one parallel stage. Occupancy spans
 * the current calendar year (Vienna cap) through 400 days ahead. A table that
 * is not migrated yet reads as empty (schema resilience).
 */
export async function loadPortfolio(supabase: any, hotelId: string, today: string) {
  const yearStart = `${today.slice(0, 4)}-01-01`;
  const horizon = addDays(today, 400);
  const [propertiesRes, roomsRes, occupancy, feedsRes, exportsRes] = await Promise.all([
    supabase.from("vr_properties").select("*").eq("hotel_id", hotelId).order("name"),
    supabase.from("rooms").select("id, number, vr_property_id, is_active, room_categories(name)").eq("hotel_id", hotelId).order("number"),
    loadOccupancy(supabase, hotelId, yearStart, horizon),
    supabase.from("vr_ical_feeds").select("id, room_id, label, url, last_synced_at, last_status, last_error, last_event_count").eq("hotel_id", hotelId).order("created_at"),
    supabase.from("vr_ical_exports").select("room_id, token").eq("hotel_id", hotelId),
  ]);
  const migrated = !propertiesRes.error;
  const units: VrUnit[] = ((roomsRes.data ?? []) as any[])
    .filter((r) => r.is_active !== false)
    .map((r) => ({ id: r.id, number: r.number, categoryName: r.room_categories?.name ?? null, propertyId: r.vr_property_id ?? null }));
  return {
    migrated,
    properties: (migrated ? propertiesRes.data ?? [] : []) as VrProperty[],
    units,
    occupancy,
    feeds: (feedsRes.error ? [] : feedsRes.data ?? []) as VrFeed[],
    exportTokens: new Map<string, string>(((exportsRes.error ? [] : exportsRes.data ?? []) as any[]).map((e) => [e.room_id, e.token])),
  };
}

/**
 * Stays touching [from, to): our own reservations (with a room) plus active
 * channel blocks imported over iCal. Channel blocks read as none before the
 * migration.
 */
export async function loadOccupancy(supabase: any, hotelId: string, from: string, to: string): Promise<Occupancy[]> {
  const [reservationsRes, blocksRes] = await Promise.all([
    fetchAllRows<any>((lo, hi) => supabase
      .from("reservations")
      .select("id, room_id, check_in, check_out, status, guests(first_name, last_name)")
      .eq("hotel_id", hotelId)
      .in("status", ["inquiry", "confirmed", "checked_in", "checked_out"])
      .not("room_id", "is", null)
      .gt("check_out", from)
      .lt("check_in", to)
      .order("id")
      .range(lo, hi)),
    fetchAllRows<any>((lo, hi) => supabase
      .from("room_blocks")
      .select("id, room_id, start_date, end_date, kind, reason")
      .eq("hotel_id", hotelId)
      .eq("kind", "channel")
      .is("released_at", null)
      .gt("end_date", from)
      .lt("start_date", to)
      .order("id")
      .range(lo, hi)),
  ]);
  return [
    ...((reservationsRes.data ?? []) as any[]).map((r) => ({
      id: `res-${r.id}`,
      roomId: r.room_id,
      start: r.check_in,
      end: r.check_out,
      source: "reservation" as const,
      label: [r.guests?.first_name, r.guests?.last_name].filter(Boolean).join(" ") || "—",
    })),
    ...((blocksRes.error ? [] : blocksRes.data ?? []) as any[]).map((b) => ({
      id: `blk-${b.id}`,
      roomId: b.room_id,
      start: b.start_date,
      end: b.end_date,
      source: "channel" as const,
      label: b.reason,
    })),
  ];
}
