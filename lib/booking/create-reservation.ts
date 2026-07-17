/* eslint-disable @typescript-eslint/no-explicit-any */
// Atomic public-booking creation. The ONLY way a guest-facing booking creates a
// guest or a reservation: the `create_public_booking` database function, which
// runs the availability recheck, the find-or-create guest and the reservation
// insert inside a single transaction (advisory-locked per hotel + room type).
//
// There is deliberately NO client-side / non-atomic fallback: if the RPC (or the
// reservations.room_type_id column it depends on) is unavailable, we FAIL CLOSED
// and never write a guest or reservation outside the transaction.

export type AtomicReservationInput = {
  hotelId: string;
  roomTypeId: string;
  ratePlanId: string;
  boardTypeId: string | null;
  rateTypeId: string | null;
  agencyId: string | null;
  marketId: string | null;
  segmentId: string | null;
  sourceId: string | null;
  status: string;
  checkIn: string;
  checkOut: string;
  adults: number;
  children: number;
  notes: string;
  guest: {
    firstName: string;
    lastName: string;
    email: string;
    phone: string;
    birthDate: string | null;
  };
};

export type BookingFailureReason = "sold_out" | "unavailable" | "error";

export type BookingOutcome =
  | { ok: true; reservationId: string }
  | { ok: false; reason: BookingFailureReason };

type DbError = { code?: string; message?: string } | null | undefined;

/** The RPC raises this when the final unit sells out between search and insert. */
export function isSoldOut(error: DbError): boolean {
  return Boolean(error?.message && /booking_sold_out/i.test(error.message));
}

/**
 * True when the atomic booking function — or the reservations.room_type_id
 * column it depends on — is not available (migration not applied). We treat
 * this as "temporarily unavailable" and fail closed rather than inserting
 * anything non-atomically.
 */
export function isBookingInfraUnavailable(error: DbError): boolean {
  if (!error) return false;
  // Function not exposed / not found (PostgREST PGRST202, Postgres 42883).
  if (error.code === "PGRST202" || error.code === "42883") return true;
  const msg = error.message ?? "";
  if (/could not find the function|schema cache/i.test(msg)) return true;
  if (/function[^]*create_public_booking[^]*does not exist/i.test(msg)) return true;
  // The inventory column the RPC writes has not been migrated (Postgres 42703).
  if (/room_type_id/i.test(msg) && (error.code === "42703" || /does not exist|schema cache/i.test(msg)))
    return true;
  return false;
}

/**
 * Create the reservation via the atomic RPC. Returns a typed outcome; the caller
 * maps it to a guest-facing message. This function performs NO other writes, so
 * a failure can never leave an orphan guest or a non-atomic reservation behind.
 */
export async function createReservationViaRpc(
  db: any,
  input: AtomicReservationInput,
): Promise<BookingOutcome> {
  const { data, error } = await db.rpc("create_public_booking", {
    p_hotel_id: input.hotelId,
    p_room_type_id: input.roomTypeId,
    p_rate_plan_id: input.ratePlanId,
    p_agency_id: input.agencyId,
    p_check_in: input.checkIn,
    p_check_out: input.checkOut,
    p_adults: input.adults,
    p_children: input.children,
    p_status: input.status,
    p_board_type_id: input.boardTypeId,
    p_rate_type_id: input.rateTypeId,
    p_market_id: input.marketId,
    p_segment_id: input.segmentId,
    p_source_id: input.sourceId,
    p_notes: input.notes,
    p_guest_first_name: input.guest.firstName,
    p_guest_last_name: input.guest.lastName,
    p_guest_email: input.guest.email,
    p_guest_phone: input.guest.phone,
    p_guest_birth_date: input.guest.birthDate,
  });
  if (!error && typeof data === "string" && data) return { ok: true, reservationId: data };
  if (isSoldOut(error)) return { ok: false, reason: "sold_out" };
  if (isBookingInfraUnavailable(error)) return { ok: false, reason: "unavailable" };
  return { ok: false, reason: "error" };
}
