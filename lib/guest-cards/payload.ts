// The registration card (guest_cards row) created for an occupant, prefilled
// from their guest profile. Shared by the front desk action and the
// Ferienwohnungen self check-in automation.

import { missingGuestCardFieldsFor } from "@/lib/guest-cards/status";

/* eslint-disable @typescript-eslint/no-explicit-any */
export type StayGuestForCard = {
  id: string;
  reservation_id: string;
  room_stay_id: string;
  guest_id: string;
  role: string;
  age_at_checkin: number | null;
  arrival_date: string;
  departure_date: string;
  guests: Record<string, any> | null;
};

export function guestCardPayload(hotelId: string, hotelCountry: string | null | undefined, stayGuest: StayGuestForCard) {
  const guest = stayGuest.guests;
  return {
    hotel_id: hotelId,
    reservation_id: stayGuest.reservation_id,
    room_stay_id: stayGuest.room_stay_id,
    stay_guest_id: stayGuest.id,
    guest_profile_id: stayGuest.guest_id,
    legal_first_name: guest?.first_name ?? null,
    legal_last_name: guest?.last_name ?? null,
    birth_date: guest?.date_of_birth ?? null,
    nationality: guest?.nationality ?? null,
    document_type: guest?.document_type ?? null,
    document_number: guest?.document_number ?? null,
    address_line: guest?.address_line ?? null,
    city: guest?.city ?? null,
    zip: guest?.zip ?? null,
    country: guest?.country ?? null,
    arrival_date: stayGuest.arrival_date,
    departure_date: stayGuest.departure_date,
    marketing_consent: Boolean(guest?.marketing_consent),
    document_issue_date: guest?.document_issue_date ?? null,
    document_issued_by: guest?.document_issued_by ?? null,
    missing_required_fields: missingGuestCardFieldsFor(hotelCountry, {
      role: stayGuest.role,
      age_at_checkin: stayGuest.age_at_checkin,
      legal_first_name: guest?.first_name,
      legal_last_name: guest?.last_name,
      birth_date: guest?.date_of_birth,
      nationality: guest?.nationality,
      document_type: guest?.document_type,
      document_number: guest?.document_number,
      document_issue_date: guest?.document_issue_date,
      document_issued_by: guest?.document_issued_by,
      address_line: guest?.address_line,
      city: guest?.city,
      zip: guest?.zip,
      country: guest?.country,
      arrival_date: stayGuest.arrival_date,
      departure_date: stayGuest.departure_date,
    }),
  };
}

// Card field → the profile field that answers it.
const PROFILE_FIELDS = {
  legal_first_name: "first_name",
  legal_last_name: "last_name",
  birth_date: "date_of_birth",
  nationality: "nationality",
  document_type: "document_type",
  document_number: "document_number",
  document_issue_date: "document_issue_date",
  document_issued_by: "document_issued_by",
  address_line: "address_line",
  city: "city",
  zip: "zip",
  country: "country",
} as const;

/**
 * A card is a copy of the profile from the day it was created. While it is still
 * a draft, its empty fields are proposed from the profile, so nobody types the
 * same details twice. Nothing is stored until the desk saves the card.
 */
export function proposeFromProfile<T extends Record<string, any>>(card: T, profile: Record<string, any> | null | undefined): { card: T; proposed: string[] } {
  if (!profile || ["COMPLETED", "VERIFIED"].includes(card.completion_status)) return { card, proposed: [] };
  const filled: Record<string, any> = { ...card };
  const proposed: string[] = [];
  for (const [field, source] of Object.entries(PROFILE_FIELDS)) {
    if (filled[field] || !profile[source]) continue;
    filled[field] = profile[source];
    proposed.push(field);
  }
  return { card: filled as T, proposed };
}

// Columns added by 20260926120000_guest_card_austria.sql; writes retry without
// them while the migration is not applied yet.
export const AUSTRIAN_CARD_COLUMNS = ["document_issue_date", "document_issued_by"] as const;

export function isMissingAustrianColumnError(error: { message?: string } | null | undefined): boolean {
  const message = error?.message ?? "";
  return AUSTRIAN_CARD_COLUMNS.some((column) => message.includes(column)) && /does not exist|schema cache|could not find/i.test(message);
}

export function withoutAustrianColumns<T extends Record<string, unknown>>(row: T): T {
  const copy = { ...row };
  for (const column of AUSTRIAN_CARD_COLUMNS) delete copy[column];
  return copy;
}
