// Pure mapper: the persisted occupant context of an EXISTING reservation (loaded
// by loadReservationOccupants) → the seed the edit panel renders. Keeping it here
// (not inline in the server page) makes the primary/accompanying reconstruction —
// stay context, stable slot keys, the optimistic-concurrency version — unit
// testable without a browser or a server runtime.

import { toSelectedGuest, type SelectedGuest } from "@/lib/front-office/guest-selection";
import type { Assignment } from "@/components/front-office/reservation-occupants";

/** One occupant slot as returned by loadReservationOccupants (kept structural so
 *  this module never imports the server action at runtime). */
export type LoadedOccupantSlot = {
  slotKey: string;
  role: "primary" | "accompanying";
  kind: "adult" | "child";
  ordinal: number;
  guest: {
    id: string;
    hotel_id: string;
    first_name: string | null;
    last_name: string | null;
    company_name: string | null;
    email: string | null;
    phone: string | null;
    city: string | null;
    nationality: string | null;
    date_of_birth: string | null;
  } | null;
  nationality: string | null;
  dateOfBirth: string | null;
  /** Primary stay contact (reservation context, not the guest profile). */
  phone: string | null;
  email: string | null;
};

export type LoadedReservationForEdit = {
  id: string;
  roomId: string | null;
  roomNumber: string | null;
  checkIn: string;
  checkOut: string;
  adults: number;
  children: number;
  /** reservations.updated_at at load time — seeds optimistic concurrency. */
  updatedAt: string | null;
  occupants: LoadedOccupantSlot[];
};

/** Everything the edit panel is SEEDED from. Plain data (crosses server→client). */
export type EditOccupantsInitial = {
  reservationId: string;
  roomId: string | null;
  roomNumber: string | null;
  checkIn: string;
  checkOut: string;
  adults: number;
  children: number;
  updatedAt: string | null;
  primaryGuest: SelectedGuest | null;
  /** Primary STAY context (may differ from the profile; never rewrites it). */
  primaryNationality: string | null;
  primaryPhone: string | null;
  primaryEmail: string | null;
  /** Accompanying seed, keyed by stable slot_key (Adult 2 = adult-1, …). Only
   *  slots carrying data (a guest, a stay nationality or a DOB) are seeded; a
   *  truly empty slot is left to the occupancy skeleton so it renders empty. */
  accompanying: Record<string, Assignment>;
};

function slotHasData(slot: LoadedOccupantSlot): boolean {
  return Boolean(slot.guest || (slot.nationality ?? "").trim() || (slot.dateOfBirth ?? "").trim());
}

/** Reconstruct the edit seed from the loaded reservation + its occupant slots. */
export function buildEditOccupantsInitial(
  reservation: LoadedReservationForEdit,
  hotelId: string,
): EditOccupantsInitial {
  const primary = reservation.occupants.find((slot) => slot.role === "primary") ?? null;
  const accompanying: Record<string, Assignment> = {};
  for (const slot of reservation.occupants) {
    if (slot.role !== "accompanying") continue;
    if (!slotHasData(slot)) continue;
    accompanying[slot.slotKey] = {
      guest: slot.guest ? toSelectedGuest(slot.guest, hotelId) : null,
      nationality: slot.nationality ?? "",
      dateOfBirth: slot.dateOfBirth ?? "",
    };
  }
  return {
    reservationId: reservation.id,
    roomId: reservation.roomId,
    roomNumber: reservation.roomNumber,
    checkIn: reservation.checkIn,
    checkOut: reservation.checkOut,
    adults: reservation.adults,
    children: reservation.children,
    updatedAt: reservation.updatedAt,
    primaryGuest: primary?.guest ? toSelectedGuest(primary.guest, hotelId) : null,
    primaryNationality: primary?.nationality ?? null,
    primaryPhone: primary?.phone ?? null,
    primaryEmail: primary?.email ?? null,
    accompanying,
  };
}
