// Pure reservation-draft rules for the reception quick form: date arithmetic,
// pre-submit validation, client-side availability preview and the optimistic
// calendar overlay merge. The database (exclusion constraint + RPC asserts)
// stays authoritative — everything here exists for speed and clarity only.

import { guestSelectionProblem, type SelectedGuest } from "@/lib/front-office/guest-selection";
import { BLOCKING_RESERVATION_STATUSES } from "@/lib/front-office/reservation-status";

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Whole nights between two ISO dates (check-in inclusive, check-out exclusive). */
export function nightsBetween(checkIn: string, checkOut: string): number {
  if (!ISO_DATE.test(checkIn) || !ISO_DATE.test(checkOut)) return 0;
  const start = Date.parse(`${checkIn}T00:00:00Z`);
  const end = Date.parse(`${checkOut}T00:00:00Z`);
  if (Number.isNaN(start) || Number.isNaN(end)) return 0;
  return Math.round((end - start) / 86_400_000);
}

export type DraftField =
  | "guest"
  | "check_in"
  | "check_out"
  | "room"
  | "adults"
  | "children";

export type DraftError = { field: DraftField; message: string };

export type ReservationDraftInput = {
  hotelId: string;
  guest: SelectedGuest | null;
  roomId: string | null;
  checkIn: string;
  checkOut: string;
  adults: number;
  children: number;
  /** max_occupancy of the selected room's category, when known. */
  roomCapacity?: number | null;
};

/**
 * Pre-submit validation. Returns every failing field (the UI focuses the first
 * one). Server-side validation remains authoritative; this only prevents the
 * obvious round-trips.
 */
export function validateReservationDraft(draft: ReservationDraftInput): DraftError[] {
  const errors: DraftError[] = [];
  const guestProblem = guestSelectionProblem(draft.guest, draft.hotelId);
  if (guestProblem === "missing") {
    errors.push({ field: "guest", message: "Misafir seçin veya yeni misafir oluşturun." });
  } else if (guestProblem === "cross_hotel") {
    errors.push({ field: "guest", message: "Seçili misafir bu otele ait değil. Misafiri yeniden seçin." });
  }
  if (!ISO_DATE.test(draft.checkIn)) {
    errors.push({ field: "check_in", message: "Giriş tarihi gerekli." });
  }
  if (!ISO_DATE.test(draft.checkOut)) {
    errors.push({ field: "check_out", message: "Çıkış tarihi gerekli." });
  } else if (ISO_DATE.test(draft.checkIn) && nightsBetween(draft.checkIn, draft.checkOut) < 1) {
    errors.push({ field: "check_out", message: "Çıkış tarihi girişten sonra olmalı (en az 1 gece)." });
  }
  if (!Number.isInteger(draft.adults) || draft.adults < 1) {
    errors.push({ field: "adults", message: "En az 1 yetişkin gerekli." });
  }
  if (!Number.isInteger(draft.children) || draft.children < 0) {
    errors.push({ field: "children", message: "Çocuk sayısı geçersiz." });
  }
  const capacity = draft.roomCapacity ?? null;
  if (
    draft.roomId &&
    capacity != null &&
    capacity > 0 &&
    Number.isInteger(draft.adults) &&
    draft.adults >= 1 &&
    Number.isInteger(draft.children) &&
    draft.children >= 0 &&
    draft.adults + draft.children > capacity
  ) {
    errors.push({
      field: "adults",
      message: `Oda kapasitesi ${capacity} kişi; ${draft.adults + draft.children} kişi seçildi.`,
    });
  }
  return errors;
}

type OverlapReservation = {
  id: string;
  room_id: string | null;
  status: string;
  check_in: string;
  check_out: string;
};

const BLOCKING_STATUSES = BLOCKING_RESERVATION_STATUSES;

/**
 * Reservations that block the given room for [checkIn, checkOut). Preview only —
 * the caller may hold a partial window of reservations; the DB decides finally.
 */
export function findRoomConflicts<T extends OverlapReservation>(
  reservations: T[],
  roomId: string,
  checkIn: string,
  checkOut: string,
  excludeReservationId?: string,
): T[] {
  if (!roomId || !ISO_DATE.test(checkIn) || !ISO_DATE.test(checkOut)) return [];
  return reservations.filter(
    (reservation) =>
      reservation.room_id === roomId &&
      reservation.id !== excludeReservationId &&
      BLOCKING_STATUSES.has(reservation.status) &&
      reservation.check_in < checkOut &&
      reservation.check_out > checkIn,
  );
}

/** Ids of rooms with at least one blocking overlap in the range. */
export function occupiedRoomIds(
  reservations: OverlapReservation[],
  checkIn: string,
  checkOut: string,
): Set<string> {
  const occupied = new Set<string>();
  if (!ISO_DATE.test(checkIn) || !ISO_DATE.test(checkOut)) return occupied;
  for (const reservation of reservations) {
    if (!reservation.room_id) continue;
    if (!BLOCKING_STATUSES.has(reservation.status)) continue;
    if (reservation.check_in < checkOut && reservation.check_out > checkIn) {
      occupied.add(reservation.room_id);
    }
  }
  return occupied;
}

/**
 * Merge the authoritative server reservation list with locally created
 * (optimistic) rows. The server row always wins on id collision, so a refetch
 * can never produce a duplicate visual entry for the same reservation.
 */
export function mergeReservations<T extends { id: string }>(server: T[], local: T[]): T[] {
  const seen = new Set(server.map((reservation) => reservation.id));
  return [...server, ...local.filter((reservation) => !seen.has(reservation.id))];
}

/** Local overlay rows that the server list now also contains (safe to drop). */
export function reconciledLocalIds(
  server: { id: string }[],
  local: { id: string }[],
): string[] {
  const seen = new Set(server.map((reservation) => reservation.id));
  return local.filter((reservation) => seen.has(reservation.id)).map((r) => r.id);
}
