/* eslint-disable @typescript-eslint/no-explicit-any */
// Typed wrappers over the AUTHENTICATED PMS reservation transaction RPCs
// (migration 202607170002). Every reservation-aggregate mutation goes through
// exactly ONE of these calls, so the whole aggregate — reservations, room_stays,
// reservation_guests, stay_guests, guest_cards and the assigned room's
// housekeeping status — is written in a single database transaction.
//
// There is deliberately NO non-atomic fallback: if the RPC (or the migration it
// lives in) is unavailable, every wrapper FAILS CLOSED with `migration_unavailable`
// and writes nothing directly to a table. The Server Actions map the typed
// outcome to a user-facing message; they never touch the aggregate tables again.

export type PmsGuestInput = {
  first_name?: string | null;
  last_name?: string | null;
  email?: string | null;
  phone?: string | null;
  date_of_birth?: string | null;
  nationality?: string | null;
  gender?: string | null;
  document_type?: string | null;
  document_number?: string | null;
  /** Stay-context contact for the primary occupant (reservation_occupants.phone/
   *  email). Distinct from `phone`/`email` above, which are PROFILE fields — these
   *  never rewrite the guest profile. */
  stay_phone?: string | null;
  stay_email?: string | null;
};

// An accompanying occupant for create_pms_reservation. Beyond the guest itself
// (existing id OR new-profile fields) it may carry OCCUPANT CONTEXT — the stable
// slot, adult/child kind, ordinal and child age-at-check-in — which the RPC
// records into reservation_occupants and mirrors onto stay_guests. The context
// keys are optional: a legacy `{ guest_id }` caller keeps working, the RPC just
// assigns a deterministic slot. `nationality`/`date_of_birth` here are the
// STAY-context copies (they never rewrite an existing guest's profile).
export type PmsAdditionalGuest = {
  guest_id?: string | null;
  /** Stable slot key, e.g. "adult-1" / "child-0". */
  slot_key?: string | null;
  /** "adult" | "child" — defaults to adult when omitted. */
  kind?: string | null;
  /** 0-based position within its kind (accompanying adults start at 1). */
  ordinal?: number | null;
  /** Child age at THIS check-in (never fabricated). */
  age_at_checkin?: number | null;
} & PmsGuestInput;

export type PmsErrorCode =
  | "not_found"
  | "invalid_transition"
  | "room_unavailable"
  | "room_not_sellable"
  | "room_required"
  | "duplicate_guest"
  | "duplicate_reservation"
  | "cancel_reason_required"
  | "registration_locked"
  | "invalid_tenant_reference"
  | "guest_name_required"
  | "occupant_context_invalid"
  | "occupant_locked"
  | "reservation_update_conflict"
  | "arrival_not_due"
  | "reopen_reason_required"
  | "forbidden"
  | "migration_unavailable"
  | "error";

export type PmsResult<T> =
  | { ok: true; data: T }
  | { ok: false; code: PmsErrorCode; detail?: string };

type DbError = { code?: string; message?: string; details?: string; detail?: string; hint?: string } | null | undefined;

// Stable SQLSTATE → typed code. The built-in exclusion_violation (23P01) from the
// room_stays / reservations double-booking constraints also means "unavailable".
const SQLSTATE_MAP: Record<string, PmsErrorCode> = {
  PT404: "not_found",
  PT409: "invalid_transition",
  PT410: "room_unavailable",
  "23P01": "room_unavailable",
  PT411: "room_not_sellable",
  PT412: "room_required",
  PT422: "duplicate_guest",
  PT423: "duplicate_reservation",
  PT424: "cancel_reason_required",
  PT425: "registration_locked",
  PT403: "invalid_tenant_reference",
  PT401: "forbidden",
  PT400: "guest_name_required",
  PT430: "occupant_context_invalid",
  PT426: "occupant_locked",
  PT427: "reservation_update_conflict",
  PT434: "arrival_not_due",
  PT435: "reopen_reason_required",
};

// Stable machine tokens (RAISE MESSAGE) — the secondary key when a proxy rewrites
// the SQLSTATE. These are controlled tokens, never free-form human text.
const TOKEN_MAP: Record<string, PmsErrorCode> = {
  pms_not_found: "not_found",
  pms_invalid_transition: "invalid_transition",
  pms_room_unavailable: "room_unavailable",
  pms_room_not_sellable: "room_not_sellable",
  pms_room_required: "room_required",
  pms_duplicate_guest: "duplicate_guest",
  pms_duplicate_reservation: "duplicate_reservation",
  pms_cancel_reason_required: "cancel_reason_required",
  pms_registration_locked: "registration_locked",
  pms_invalid_tenant_reference: "invalid_tenant_reference",
  pms_forbidden: "forbidden",
  pms_guest_name_required: "guest_name_required",
  pms_occupant_context_invalid: "occupant_context_invalid",
  pms_occupant_locked: "occupant_locked",
  pms_reservation_update_conflict: "reservation_update_conflict",
  pms_arrival_not_due: "arrival_not_due",
  pms_reopen_reason_required: "reopen_reason_required",
};

/**
 * True when the transaction RPC — or the migration it lives in — is not
 * available (not applied yet). Mirrors lib/booking/create-reservation.ts. When
 * this is true the caller FAILS CLOSED and performs no direct-table write.
 */
export function isPmsMigrationUnavailable(error: DbError): boolean {
  if (!error) return false;
  if (error.code === "PGRST202" || error.code === "42883") return true;
  const msg = error.message ?? "";
  if (/could not find the function|schema cache/i.test(msg)) return true;
  if (/function[^]*(?:create|update|set|transition|add|remove|reopen)_pms[^]*does not exist/i.test(msg)) return true;
  return false;
}

function classify(error: DbError): { code: PmsErrorCode; detail?: string } {
  if (isPmsMigrationUnavailable(error)) return { code: "migration_unavailable" };
  const detail = error?.details ?? error?.detail ?? undefined;
  const code =
    (error?.code ? SQLSTATE_MAP[error.code] : undefined) ??
    TOKEN_MAP[(error?.message ?? "").trim()] ??
    "error";
  return detail ? { code, detail } : { code };
}

async function callRpc<T>(
  db: any,
  name: string,
  args: Record<string, unknown>,
  map: (data: any) => T,
): Promise<PmsResult<T>> {
  const { data, error } = await db.rpc(name, args);
  if (!error && data != null) return { ok: true, data: map(data) };
  if (!error) return { ok: false, code: "error" };
  return { ok: false, ...classify(error) };
}

// ── 1) Create (full form AND reception quick form share this) ────────────────
export type CreatePmsReservationInput = {
  hotelId: string;
  roomId: string | null;
  status: string;
  checkIn: string;
  checkOut: string;
  adults: number;
  children: number;
  notes: string | null;
  reservationType: string;
  boardTypeId: string | null;
  rateTypeId: string | null;
  agencyId: string | null;
  marketId: string | null;
  segmentId: string | null;
  sourceId: string | null;
  ratePlanId: string | null;
  primaryGuestId: string | null;
  guest: PmsGuestInput | null;
  additionalGuests: PmsAdditionalGuest[];
};

export function createPmsReservation(
  db: any,
  input: CreatePmsReservationInput,
): Promise<PmsResult<{ reservationId: string; primaryGuestId: string }>> {
  return callRpc(
    db,
    "create_pms_reservation",
    {
      p_hotel_id: input.hotelId,
      p_room_id: input.roomId,
      p_status: input.status,
      p_check_in: input.checkIn,
      p_check_out: input.checkOut,
      p_adults: input.adults,
      p_children: input.children,
      p_notes: input.notes,
      p_reservation_type: input.reservationType,
      p_board_type_id: input.boardTypeId,
      p_rate_type_id: input.rateTypeId,
      p_agency_id: input.agencyId,
      p_market_id: input.marketId,
      p_segment_id: input.segmentId,
      p_source_id: input.sourceId,
      p_rate_plan_id: input.ratePlanId,
      p_primary_guest_id: input.primaryGuestId,
      p_guest: input.guest,
      p_additional_guests: input.additionalGuests,
    },
    (data) => ({ reservationId: data.reservation_id, primaryGuestId: data.primary_guest_id }),
  );
}

// ── 2) Update reservation details ────────────────────────────────────────────
export type UpdatePmsReservationInput = {
  hotelId: string;
  reservationId: string;
  roomId: string | null;
  checkIn: string;
  checkOut: string;
  adults: number;
  children: number;
  notes: string | null;
  reservationType: string;
  boardTypeId: string | null;
  rateTypeId: string | null;
  agencyId: string | null;
  marketId: string | null;
  segmentId: string | null;
  sourceId: string | null;
  ratePlanId: string | null;
  primaryGuestId: string | null;
  guest: PmsGuestInput | null;
};

export function updatePmsReservation(
  db: any,
  input: UpdatePmsReservationInput,
): Promise<PmsResult<{ reservationId: string; primaryGuestId: string }>> {
  return callRpc(
    db,
    "update_pms_reservation",
    {
      p_hotel_id: input.hotelId,
      p_reservation_id: input.reservationId,
      p_room_id: input.roomId,
      p_check_in: input.checkIn,
      p_check_out: input.checkOut,
      p_adults: input.adults,
      p_children: input.children,
      p_notes: input.notes,
      p_reservation_type: input.reservationType,
      p_board_type_id: input.boardTypeId,
      p_rate_type_id: input.rateTypeId,
      p_agency_id: input.agencyId,
      p_market_id: input.marketId,
      p_segment_id: input.segmentId,
      p_source_id: input.sourceId,
      p_rate_plan_id: input.ratePlanId,
      p_primary_guest_id: input.primaryGuestId,
      p_guest: input.guest,
    },
    (data) => ({ reservationId: data.reservation_id, primaryGuestId: data.primary_guest_id }),
  );
}

// ── 2b) Update reservation details AND reconcile occupants in one transaction ─
// Same shape as update, plus the occupant payload (identical to create's). The
// RPC inserts new slots, updates existing ones, removes those no longer present
// (preserving stable slot identity), blocks removal of legally-locked occupants
// (occupant_locked) and rebuilds the stay — all atomically.
export type UpdatePmsReservationWithOccupantsInput = UpdatePmsReservationInput & {
  additionalGuests: PmsAdditionalGuest[];
  /** Optimistic concurrency: the reservations.updated_at the caller loaded. When
   *  it no longer matches, the RPC rejects with reservation_update_conflict. */
  expectedUpdatedAt: string | null;
};

export function updatePmsReservationWithOccupants(
  db: any,
  input: UpdatePmsReservationWithOccupantsInput,
): Promise<PmsResult<{ reservationId: string; primaryGuestId: string }>> {
  return callRpc(
    db,
    "update_pms_reservation_occupants",
    {
      p_hotel_id: input.hotelId,
      p_reservation_id: input.reservationId,
      p_room_id: input.roomId,
      p_check_in: input.checkIn,
      p_check_out: input.checkOut,
      p_adults: input.adults,
      p_children: input.children,
      p_notes: input.notes,
      p_reservation_type: input.reservationType,
      p_board_type_id: input.boardTypeId,
      p_rate_type_id: input.rateTypeId,
      p_agency_id: input.agencyId,
      p_market_id: input.marketId,
      p_segment_id: input.segmentId,
      p_source_id: input.sourceId,
      p_rate_plan_id: input.ratePlanId,
      p_primary_guest_id: input.primaryGuestId,
      p_guest: input.guest,
      p_additional_guests: input.additionalGuests,
      p_expected_updated_at: input.expectedUpdatedAt,
    },
    (data) => ({ reservationId: data.reservation_id, primaryGuestId: data.primary_guest_id }),
  );
}

// ── 3) Placement: assign / auto-assign / clear / move ────────────────────────
export type SetPmsPlacementInput = {
  hotelId: string;
  reservationId: string;
  roomId: string | null;
  checkIn: string | null;
  checkOut: string | null;
  auto: boolean;
};

export function setPmsReservationPlacement(
  db: any,
  input: SetPmsPlacementInput,
): Promise<PmsResult<{ reservationId: string; roomId: string | null }>> {
  return callRpc(
    db,
    "set_pms_reservation_placement",
    {
      p_hotel_id: input.hotelId,
      p_reservation_id: input.reservationId,
      p_room_id: input.roomId,
      p_check_in: input.checkIn,
      p_check_out: input.checkOut,
      p_auto: input.auto,
    },
    (data) => ({ reservationId: data.reservation_id, roomId: data.room_id ?? null }),
  );
}

// ── 4) Status transition: check-in / check-out / cancel / no-show ────────────
export type TransitionPmsReservationInput = {
  hotelId: string;
  reservationId: string;
  targetStatus: string;
  cancelReasonId: string | null;
  cancelNote: string | null;
};

export function transitionPmsReservation(
  db: any,
  input: TransitionPmsReservationInput,
): Promise<PmsResult<{ reservationId: string; status: string }>> {
  return callRpc(
    db,
    "transition_pms_reservation",
    {
      p_hotel_id: input.hotelId,
      p_reservation_id: input.reservationId,
      p_target_status: input.targetStatus,
      p_cancel_reason_id: input.cancelReasonId,
      p_cancel_note: input.cancelNote,
    },
    (data) => ({ reservationId: data.reservation_id, status: data.status }),
  );
}

// ── 4b) Lifecycle corrections: reinstate / undo check-in / undo check-out ────
export type ReopenAction = "reinstate" | "undo_check_in" | "undo_check_out";

export function reopenPmsReservation(
  db: any,
  input: { hotelId: string; reservationId: string; action: ReopenAction; reason: string },
): Promise<PmsResult<{ reservationId: string; status: string; roomReleased: boolean }>> {
  return callRpc(
    db,
    "reopen_pms_reservation",
    {
      p_hotel_id: input.hotelId,
      p_reservation_id: input.reservationId,
      p_action: input.action,
      p_reason: input.reason,
    },
    (data) => ({ reservationId: data.reservation_id, status: data.status, roomReleased: Boolean(data.room_released) }),
  );
}

// ── 5) Add an additional guest ───────────────────────────────────────────────
export function addPmsReservationGuest(
  db: any,
  input: { hotelId: string; reservationId: string; guestId: string },
): Promise<PmsResult<{ reservationId: string; guestId: string }>> {
  return callRpc(
    db,
    "add_pms_reservation_guest",
    { p_hotel_id: input.hotelId, p_reservation_id: input.reservationId, p_guest_id: input.guestId },
    (data) => ({ reservationId: data.reservation_id, guestId: data.guest_id }),
  );
}

// ── 6) Remove an additional guest ────────────────────────────────────────────
export function removePmsReservationGuest(
  db: any,
  input: { hotelId: string; reservationId: string; guestId: string },
): Promise<PmsResult<{ reservationId: string; guestId: string }>> {
  return callRpc(
    db,
    "remove_pms_reservation_guest",
    { p_hotel_id: input.hotelId, p_reservation_id: input.reservationId, p_guest_id: input.guestId },
    (data) => ({ reservationId: data.reservation_id, guestId: data.guest_id }),
  );
}

/**
 * Map a typed PMS failure to a receptionist-facing English message. Server
 * Actions localize/override where they already have specific copy (e.g. the
 * Turkish reception strings). `migration_unavailable` is the fail-closed message.
 */
export function pmsErrorMessage(code: PmsErrorCode, detail?: string): string {
  switch (code) {
    case "not_found":
      return "Reservation not found.";
    case "invalid_transition":
      if (detail === "room_locked") return "Cannot remove room from an active or departed stay.";
      if (detail === "remove_primary") return "Primary guest cannot be removed as an additional guest.";
      if (detail === "primary_as_additional") return "Primary guest cannot be added as an additional guest.";
      return "This status change is not allowed.";
    case "room_unavailable":
      if (detail === "still_occupied")
        return "The previous guest in this room has not checked out yet. Check them out (or move them) before checking in the next guest.";
      return "Room is not available for these dates.";
    case "room_not_sellable":
      if (detail === "inactive") return "Room is inactive and cannot be booked.";
      if (detail === "out_of_order") return "Room is marked out of order and cannot be booked.";
      if (detail === "inspection") return "Room must be inspected before it can be sold.";
      return "Room cannot be sold.";
    case "room_required":
      return "Assign a room before check-in. Open Available Rooms and select a room.";
    case "duplicate_guest": {
      const label = detail === "email" ? "e-mail" : detail === "phone" ? "phone" : detail === "document_number" ? "ID/passport number" : "value";
      return `A guest with this ${label} already exists. Duplicate guests are blocked by the hotel settings.`;
    }
    case "duplicate_reservation":
      return "This guest already has a reservation in this date range (duplicate catch is on in the hotel settings).";
    case "cancel_reason_required":
      return "A cancellation reason is required (hotel settings). Open the reservation and cancel it with a reason.";
    case "registration_locked":
      if (detail === "clear_room")
        return "This room has a completed or verified registration card and cannot be cleared. Cancel the registration first.";
      if (detail === "room_change")
        return "This stay has a completed or verified registration card and cannot be moved to another room. Cancel the registration first.";
      return "The dates cannot be changed: a completed or verified registration card is on file for this stay.";
    case "invalid_tenant_reference":
      return "Select valid records for this hotel.";
    case "guest_name_required":
      return "Enter a guest name or pick an existing guest.";
    case "occupant_context_invalid":
      return "Guest occupancy details are invalid. Please review the occupants.";
    case "occupant_locked":
      return "An occupant has a completed registration and cannot be removed or changed. Cancel the registration first.";
    case "reservation_update_conflict":
      return "The reservation was changed by someone else. Reload and try again.";
    case "arrival_not_due":
      return detail === "no_show"
        ? "No-show can only be recorded from the arrival day on."
        : "Check-in is only possible from the arrival day on. Move the arrival date first for an early arrival.";
    case "reopen_reason_required":
      return "A reason is required for this correction.";
    case "forbidden":
      return "You are not a member of this hotel.";
    case "migration_unavailable":
      return "Reservation transaction infrastructure is unavailable. Apply the latest database migration.";
    default:
      return "Could not complete the reservation operation.";
  }
}
