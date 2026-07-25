// THE canonical physical-room availability service. Every room selector — new
// reservation, edit, reception drawer, quick reservation, move-dates,
// change-room, check-in, walk-in, group assignment, availability search, room
// rack — resolves selectable rooms through this ONE pure module, so overlap and
// sellability are computed identically everywhere (the DB exclusion constraint
// remains the final concurrency guard).
//
// Stay semantics are the hotel canon: check-in inclusive, check-out exclusive,
// overlap interval [check_in, check_out). Blocking statuses reuse the single set
// from reservation-draft (confirmed / checked_in); cancelled, no_show,
// checked_out, inquiry/option and pristine rows never hold a physical room.

import { BLOCKING_RESERVATION_STATUSES } from "@/lib/front-office/reservation-status";

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Why a room is not offered (only `available` is selectable). */
export type RoomAvailabilityState =
  | "available"
  | "occupied"
  | "out_of_order"
  | "not_inspected"
  | "inactive"
  | "wrong_type"
  | "too_small"
  | "unavailable";

export type AvailableRoomOption = {
  id: string;
  number: string;
  roomTypeId: string | null;
  roomTypeCode?: string | null;
  roomTypeName?: string | null;
  floor?: string | null;
  housekeepingStatus?: string | null;
  /** Set when the room is blocked by exactly one reservation (drives messaging). */
  currentlyAssignedToReservationId?: string | null;
  capacity?: number | null;
  /** The resolved state; the room is selectable iff state === "available". */
  state: RoomAvailabilityState;
};

export type RoomInput = {
  id: string;
  number: string;
  floor?: string | null;
  housekeeping_status?: string | null;
  is_active?: boolean | null;
  category_id?: string | null;
  capacity?: number | null;
  room_categories?: { name?: string | null; code?: string | null; capacity?: number | null } | null;
};

/**
 * A blocking occupancy record. Both `reservations` (with a room_id) and
 * `room_stays` map onto this shape; the caller merges the sources and the
 * `reservation_id` lets us (a) exclude the reservation being edited and
 * (b) dedupe the same reservation appearing in two source tables.
 */
export type StayBlock = {
  reservation_id: string | null;
  room_id: string | null;
  status: string;
  check_in: string;
  check_out: string;
};

export type AvailabilityQuery = {
  from: string;
  to: string;
  today?: string;
  /** The reservation being edited — it must never conflict with itself. */
  excludeReservationId?: string | null;
  /** Restrict to a room type/category (others become `wrong_type`). */
  roomTypeId?: string | null;
  /** Minimum capacity (occupants); smaller rooms become `too_small`. */
  requiredCapacity?: number | null;
  /** Hotel policy: rooms must be inspected (clean) before sale. */
  requireInspection?: boolean;
};

function validRange(from: string, to: string): boolean {
  return ISO_DATE.test(from) && ISO_DATE.test(to) && from < to;
}

/** Canonical [check_in, check_out) overlap for a single block. */
export function stayOverlaps(block: { check_in: string; check_out: string }, from: string, to: string): boolean {
  return block.check_in < to && block.check_out > from;
}

/** The blocks that occupy a given room in [from,to), excluding the edited
 *  reservation and deduped by owning reservation so one reservation counts once. */
export function blocksForRoom(
  blocks: readonly StayBlock[],
  roomId: string,
  query: AvailabilityQuery,
): StayBlock[] {
  const seen = new Set<string>();
  const out: StayBlock[] = [];
  for (const block of blocks) {
    if (block.room_id !== roomId) continue;
    if (!BLOCKING_RESERVATION_STATUSES.has(block.status)) continue;
    if (query.excludeReservationId && block.reservation_id === query.excludeReservationId) continue;
    if (!stayOverlaps(block, query.from, query.to)) continue;
    const key = block.reservation_id ?? `anon:${block.check_in}:${block.check_out}`;
    if (seen.has(key)) continue; // same reservation via reservation + room_stay row
    seen.add(key);
    out.push(block);
  }
  return out;
}

function categoryOf(room: RoomInput) {
  return {
    roomTypeId: room.category_id ?? null,
    roomTypeCode: room.room_categories?.code ?? null,
    roomTypeName: room.room_categories?.name ?? null,
    capacity: room.capacity ?? room.room_categories?.capacity ?? null,
  };
}

/**
 * Resolve every room to a typed option with its availability state. Occupancy is
 * evaluated only when the date range is valid; with an invalid range no room is
 * marked occupied (dates drive availability — see refresh rule).
 */
export function buildAvailableRoomOptions(
  rooms: readonly RoomInput[],
  blocks: readonly StayBlock[],
  query: AvailabilityQuery,
): AvailableRoomOption[] {
  const rangeOk = validRange(query.from, query.to);
  return rooms.map((room) => {
    const cat = categoryOf(room);
    const base: AvailableRoomOption = {
      id: room.id,
      number: room.number,
      roomTypeId: cat.roomTypeId,
      roomTypeCode: cat.roomTypeCode,
      roomTypeName: cat.roomTypeName,
      floor: room.floor ?? null,
      housekeepingStatus: room.housekeeping_status ?? null,
      capacity: cat.capacity,
      currentlyAssignedToReservationId: null,
      state: "available",
    };

    // Sellability gates (independent of dates) come first.
    if (room.is_active === false) return { ...base, state: "inactive" };
    if (room.housekeeping_status === "out_of_order") return { ...base, state: "out_of_order" };
    if (query.roomTypeId && cat.roomTypeId !== query.roomTypeId) return { ...base, state: "wrong_type" };
    if (query.requiredCapacity && cat.capacity != null && cat.capacity < query.requiredCapacity) {
      return { ...base, state: "too_small" };
    }
    if (query.requireInspection && room.housekeeping_status === "dirty") {
      return { ...base, state: "not_inspected" };
    }

    // Occupancy last: a room is only "occupied" when a real conflicting block
    // exists for the requested dates.
    if (rangeOk) {
      const conflicts = blocksForRoom(blocks, room.id, query);
      if (conflicts.length > 0) {
        return {
          ...base,
          state: "occupied",
          currentlyAssignedToReservationId: conflicts.length === 1 ? conflicts[0].reservation_id : null,
        };
      }
    }
    return base;
  });
}

/**
 * The rooms a selector may OFFER: exactly those with state === "available". The
 * room currently assigned to the reservation being edited stays offerable for
 * its own unchanged stay because `excludeReservationId` drops its own block, so
 * it resolves to "available" — unless ANOTHER reservation now conflicts, in
 * which case it is correctly excluded and the operator must re-pick.
 */
export function selectableRoomOptions(options: readonly AvailableRoomOption[]): AvailableRoomOption[] {
  return options.filter((option) => option.state === "available");
}

/** Rooms to surface in a management-only "unavailable" section (never selectable). */
export function unavailableRoomOptions(options: readonly AvailableRoomOption[]): AvailableRoomOption[] {
  return options.filter((option) => option.state !== "available");
}

/**
 * After a date/room-type change: is `roomId` still selectable? Returns the room's
 * resolved state so the caller can either keep it or force a re-pick with a clear
 * warning. `null` when the room is not in the set at all.
 */
export function roomStateAfterChange(
  options: readonly AvailableRoomOption[],
  roomId: string,
): RoomAvailabilityState | null {
  return options.find((option) => option.id === roomId)?.state ?? null;
}

/** True when a previously-selected room can no longer be kept (needs a re-pick). */
export function selectedRoomNeedsRepick(
  options: readonly AvailableRoomOption[],
  roomId: string | null | undefined,
): boolean {
  if (!roomId) return false;
  const state = roomStateAfterChange(options, roomId);
  return state != null && state !== "available";
}
