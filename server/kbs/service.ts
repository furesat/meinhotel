/* eslint-disable @typescript-eslint/no-explicit-any */
import "server-only";

import { buildKbsLists, type KbsLists, type KbsOccupant } from "@/lib/kbs/police-list";

/** Load every occupant touching `date` and build the KBS lists for it. */
export async function loadKbsLists(supabase: any, hotelId: string, date: string): Promise<{ lists: KbsLists; error: string | null }> {
  const { data, error } = await supabase
    .from("stay_guests")
    .select(
      "id, reservation_id, role, occupant_status, arrival_date, departure_date, guests(first_name, last_name, gender, date_of_birth, nationality, document_type, document_number, place_of_birth), reservations(status, rooms(number))",
    )
    .eq("hotel_id", hotelId)
    .lte("arrival_date", date)
    .gte("departure_date", date)
    .limit(5000);
  const occupants: KbsOccupant[] = ((data ?? []) as any[]).map((row) => ({
    stayGuestId: row.id,
    reservationId: row.reservation_id,
    reservationStatus: row.reservations?.status ?? "",
    occupantStatus: row.occupant_status ?? "",
    role: row.role ?? "",
    arrivalDate: row.arrival_date,
    departureDate: row.departure_date,
    roomNumber: row.reservations?.rooms?.number ?? null,
    guest: {
      first_name: row.guests?.first_name ?? null,
      last_name: row.guests?.last_name ?? null,
      gender: row.guests?.gender ?? null,
      date_of_birth: row.guests?.date_of_birth ?? null,
      nationality: row.guests?.nationality ?? null,
      document_type: row.guests?.document_type ?? null,
      document_number: row.guests?.document_number ?? null,
      place_of_birth: row.guests?.place_of_birth ?? null,
    },
  }));
  return { lists: buildKbsLists(occupants, date), error: error ? String(error.message ?? "query failed") : null };
}
