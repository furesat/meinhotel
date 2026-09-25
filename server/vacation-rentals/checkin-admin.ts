/* eslint-disable @typescript-eslint/no-explicit-any */
import "server-only";

import { addDays } from "@/lib/vacation-rentals/portfolio";
import { registrationComplete } from "@/lib/vacation-rentals/self-checkin";

export type CheckinArrival = {
  reservationId: string;
  roomId: string;
  unitNumber: string;
  propertyName: string;
  checkIn: string;
  checkOut: string;
  status: string;
  guestName: string;
  guestEmail: string | null;
  cardsTotal: number;
  cardsComplete: number;
  registrationDone: boolean;
  token: string | null;
  sentAt: string | null;
  viewedAt: string | null;
};

/** Apartment arrivals of the next 14 days (and guests in house) with their self check-in state. */
export async function loadCheckinArrivals(supabase: any, hotelId: string, today: string): Promise<{ available: boolean; arrivals: CheckinArrival[] }> {
  const [roomsRes, propsRes] = await Promise.all([
    supabase.from("rooms").select("id, number, vr_property_id").eq("hotel_id", hotelId).not("vr_property_id", "is", null),
    supabase.from("vr_properties").select("id, name").eq("hotel_id", hotelId),
  ]);
  if (roomsRes.error || propsRes.error) return { available: false, arrivals: [] };
  const props = new Map(((propsRes.data ?? []) as any[]).map((p) => [p.id, p.name as string]));
  const rooms = new Map(((roomsRes.data ?? []) as any[]).map((r) => [r.id, { number: r.number as string, propertyName: props.get(r.vr_property_id) ?? "" }]));
  if (!rooms.size) return { available: true, arrivals: [] };
  const { data: reservations } = await supabase
    .from("reservations")
    .select("id, room_id, check_in, check_out, status, guests(first_name, last_name, email)")
    .eq("hotel_id", hotelId)
    .in("status", ["confirmed", "checked_in"])
    .in("room_id", [...rooms.keys()])
    .gte("check_out", today)
    .lte("check_in", addDays(today, 14))
    .order("check_in")
    .limit(500);
  const list = (reservations ?? []) as any[];
  if (!list.length) return { available: true, arrivals: [] };
  const ids = list.map((r) => r.id);
  const [linksRes, cardsRes] = await Promise.all([
    supabase.from("vr_checkin_links").select("reservation_id, token, sent_at, last_viewed_at").eq("hotel_id", hotelId).in("reservation_id", ids),
    supabase.from("guest_cards").select("reservation_id, completion_status").eq("hotel_id", hotelId).in("reservation_id", ids).neq("completion_status", "CANCELLED"),
  ]);
  const links = new Map(((linksRes.error ? [] : linksRes.data ?? []) as any[]).map((l) => [l.reservation_id, l]));
  const cardsBy = new Map<string, { completion_status: string }[]>();
  for (const c of (cardsRes.data ?? []) as any[]) cardsBy.set(c.reservation_id, [...(cardsBy.get(c.reservation_id) ?? []), c]);
  return {
    available: !linksRes.error,
    arrivals: list.map((r) => {
      const cards = cardsBy.get(r.id) ?? [];
      const link = links.get(r.id);
      const room = rooms.get(r.room_id)!;
      return {
        reservationId: r.id,
        roomId: r.room_id,
        unitNumber: room.number,
        propertyName: room.propertyName,
        checkIn: r.check_in,
        checkOut: r.check_out,
        status: r.status,
        guestName: [r.guests?.first_name, r.guests?.last_name].filter(Boolean).join(" ") || "—",
        guestEmail: r.guests?.email ?? null,
        cardsTotal: cards.length,
        cardsComplete: cards.filter((c) => c.completion_status === "COMPLETED" || c.completion_status === "VERIFIED").length,
        registrationDone: registrationComplete(cards),
        token: link?.token ?? null,
        sentAt: link?.sent_at ?? null,
        viewedAt: link?.last_viewed_at ?? null,
      };
    }),
  };
}
