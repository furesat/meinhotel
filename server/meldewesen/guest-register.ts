/* eslint-disable @typescript-eslint/no-explicit-any */
import { fetchAllRows } from "@/lib/supabase/fetch-all";
import "server-only";

import { applyPropertyCityTax, readCityTaxPolicy, type CityTaxPolicy } from "@/lib/city-tax/city-tax";
import { municipalityKey, type RegisterCard } from "@/lib/meldewesen/guest-register";

/** Registration cards whose stay overlaps [start, end). */
export async function loadRegisterCards(supabase: any, hotelId: string, period: { start: string; end: string }): Promise<{ cards: RegisterCard[]; error: string | null }> {
  const { data, error } = await fetchAllRows<any>((from, to) => (supabase.from("guest_cards" as never) as any)
    .select("*, stay_guests(role, age_at_checkin, occupant_status), reservations(status, rooms(number, vr_property_id))")
    .eq("hotel_id", hotelId)
    .lt("arrival_date", period.end)
    .gt("departure_date", period.start)
    .order("id")
    .range(from, to));
  const cards: RegisterCard[] = data.map((row) => {
    const stayGuest = Array.isArray(row.stay_guests) ? row.stay_guests[0] : row.stay_guests;
    return {
      id: row.id,
      reservationId: row.reservation_id,
      reservationStatus: row.reservations?.status ?? "",
      occupantStatus: stayGuest?.occupant_status ?? "",
      roomNumber: row.reservations?.rooms?.number ?? null,
      propertyId: row.reservations?.rooms?.vr_property_id ?? null,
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

/**
 * Ortstaxe policy and municipality per register row. Hotel rooms use the
 * hotel policy and the hotel's town; Ferienwohnungen use their Objekt's
 * municipality and rate. Without the module / migration everything is "hotel".
 */
export async function loadRegisterAreas(supabase: any, hotel: { id: string; name: string; city_tax_cents?: number | null; settings?: unknown; address_city?: string | null }) {
  const hotelPolicy = readCityTaxPolicy(hotel);
  const { data, error } = await (supabase.from("vr_properties" as never) as any).select("*").eq("hotel_id", hotel.id);
  const properties = new Map<string, any>(((error ? [] : data ?? []) as any[]).map((p) => [p.id, p]));
  const hotelKey = municipalityKey(null, hotel.address_city);
  const hotelLabel = hotel.address_city?.trim() || hotel.name;
  const areaOf = (row: { propertyId?: string | null }) => {
    const p = row.propertyId ? properties.get(row.propertyId) : null;
    const key = p ? municipalityKey(p.municipality, p.city) : null;
    if (!key || key === hotelKey) return { key: "hotel", label: hotelLabel };
    return { key, label: (p.municipality || p.city).trim() };
  };
  const policyFor = (card: RegisterCard): CityTaxPolicy => applyPropertyCityTax(hotelPolicy, card.propertyId ? properties.get(card.propertyId) : null);
  return { hotelPolicy, policyFor, areaOf, hasProperties: properties.size > 0 };
}
