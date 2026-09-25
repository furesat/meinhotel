/* eslint-disable @typescript-eslint/no-explicit-any */
import "server-only";

import type { RegisterCard } from "@/lib/meldewesen/guest-register";

/** Registration cards whose stay overlaps [start, end). */
export async function loadRegisterCards(supabase: any, hotelId: string, period: { start: string; end: string }): Promise<{ cards: RegisterCard[]; error: string | null }> {
  const { data, error } = await (supabase.from("guest_cards" as never) as any)
    .select("*, stay_guests(role, age_at_checkin, occupant_status), reservations(status, rooms(number))")
    .eq("hotel_id", hotelId)
    .lt("arrival_date", period.end)
    .gt("departure_date", period.start)
    .limit(10000);
  const cards: RegisterCard[] = ((data ?? []) as any[]).map((row) => {
    const stayGuest = Array.isArray(row.stay_guests) ? row.stay_guests[0] : row.stay_guests;
    return {
      id: row.id,
      reservationId: row.reservation_id,
      reservationStatus: row.reservations?.status ?? "",
      occupantStatus: stayGuest?.occupant_status ?? "",
      roomNumber: row.reservations?.rooms?.number ?? null,
      role: stayGuest?.role ?? "ACCOMPANYING",
      age_at_checkin: stayGuest?.age_at_checkin ?? null,
      legal_first_name: row.legal_first_name,
      legal_last_name: row.legal_last_name,
      birth_date: row.birth_date,
      nationality: row.nationality,
      document_type: row.document_type,
      document_number: row.document_number,
      document_issue_date: row.document_issue_date ?? null,
      document_issued_by: row.document_issued_by ?? null,
      address_line: row.address_line,
      city: row.city,
      zip: row.zip,
      country: row.country,
      arrival_date: row.arrival_date,
      departure_date: row.departure_date,
      completion_status: row.completion_status,
    };
  });
  return { cards, error: error ? String(error.message ?? "query failed") : null };
}
