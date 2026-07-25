// THE canonical physical-room availability policy. Every room selector — new
// reservation, edit, reception drawer, quick reservation, move-dates,
// change-room, check-in, walk-in, group assignment — resolves selectable rooms
// through this ONE pure module, so overlap, capacity and sellability are computed
// identically everywhere. The authoritative DATA is loaded server-side
// (server/room-availability/service.ts); this module is the pure policy it feeds.
//
// Stay semantics are the hotel canon: check-in inclusive, check-out exclusive,
// overlap interval [check_in, check_out). Blocking statuses are source-aware
// (reservation-status.ts): reservations block on confirmed/checked_in, room_stays
// on reserved/in_house. Availability FAILS CLOSED on invalid dates.

import { isBlockingOccupancy, type OccupancySource } from "@/lib/front-office/reservation-status";

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Why a room is not offered (only `available` is selectable). */
export type RoomAvailabilityState =
  | "available"
  | "dates_required"
  | "invalid_date_range"
  | "occupied"
  | "out_of_order"
  | "maintenance_block"
  | "not_inspected"
  | "inactive"
  | "wrong_type"
  | "adult_capacity"
  | "child_capacity"
  | "total_capacity"
  | "below_min"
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
  maxOccupancy?: number | null;
  maxAdults?: number | null;
  maxChildren?: number | null;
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
  /** Under active out-of-order/maintenance period (when such a source exists). */
  maintenance_blocked?: boolean | null;
  room_categories?: {
    name?: string | null;
    code?: string | null;
    min_occupancy?: number | null;
    max_occupancy?: number | null;
    max_adults?: number | null;
    max_children?: number | null;
  } | null;
};

/**
 * A blocking occupancy record. Both `room_stays` (authoritative) and
 * `reservations` (transitional compat) map onto this shape; `source` selects the
 * right blocking vocabulary and `reservation_id` lets us exclude the edited
 * reservation and dedupe the same reservation across both source tables.
 */
export type StayBlock = {
  reservation_id: string | null;
  room_id: string | null;
  status: string;
  source: OccupancySource;
  check_in: string;
  check_out: string;
};

export type AvailabilityQuery = {
  from: string;
  to: string;
  /** The reservation being edited — it must never conflict with itself. */
  excludeReservationId?: string | null;
  /** Restrict to a room type/category (others become `wrong_type`). */
  roomTypeId?: string | null;
  adults?: number | null;
  children?: number | null;
  /** Hotel policy: rooms must be inspected (housekeeping === 'inspected') to sell. */
  requireInspection?: boolean;
};

export type DateValidity = "ok" | "dates_required" | "invalid_date_range";

/** Fail-closed date gate (Part 2): empty → dates_required, bad/backwards → invalid. */
export function dateValidity(from: string, to: string): DateValidity {
  if (!from || !to) return "dates_required";
  if (!ISO_DATE.test(from) || !ISO_DATE.test(to) || from >= to) return "invalid_date_range";
  return "ok";
}

/** Canonical [check_in, check_out) overlap for a single block. */
export function stayOverlaps(block: { check_in: string; check_out: string }, from: string, to: string): boolean {
  return block.check_in < to && block.check_out > from;
}

/** Blocks occupying a room in [from,to), excluding the edited reservation and
 *  deduped by owning reservation (a reservation in BOTH tables counts once). */
export function blocksForRoom(
  blocks: readonly StayBlock[],
  roomId: string,
  query: AvailabilityQuery,
): StayBlock[] {
  const seen = new Set<string>();
  const out: StayBlock[] = [];
  for (const block of blocks) {
    if (block.room_id !== roomId) continue;
    if (!isBlockingOccupancy(block.status, block.source)) continue;
    if (query.excludeReservationId && block.reservation_id === query.excludeReservationId) continue;
    if (!stayOverlaps(block, query.from, query.to)) continue;
    const key = block.reservation_id ?? `anon:${block.source}:${block.check_in}:${block.check_out}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(block);
  }
  return out;
}

function categoryOf(room: RoomInput) {
  const c = room.room_categories ?? {};
  return {
    roomTypeId: room.category_id ?? null,
    roomTypeCode: c.code ?? null,
    roomTypeName: c.name ?? null,
    minOccupancy: c.min_occupancy ?? null,
    maxOccupancy: c.max_occupancy ?? null,
    maxAdults: c.max_adults ?? null,
    maxChildren: c.max_children ?? null,
  };
}

/**
 * Resolve every room to a typed option with its availability state. Order of
 * precedence: invalid dates (fail closed) → sellability (inactive / out-of-order
 * / maintenance / inspection / type / capacity) → occupancy. Missing capacity
 * data is treated as UNLIMITED (documented fail-safe: never hide a room the DB
 * would accept just because a category lacks capacity metadata).
 */
export function buildAvailableRoomOptions(
  rooms: readonly RoomInput[],
  blocks: readonly StayBlock[],
  query: AvailabilityQuery,
): AvailableRoomOption[] {
  const validity = dateValidity(query.from, query.to);
  const adults = query.adults ?? null;
  const children = query.children ?? null;
  const total = adults != null || children != null ? (adults ?? 0) + (children ?? 0) : null;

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
      maxOccupancy: cat.maxOccupancy,
      maxAdults: cat.maxAdults,
      maxChildren: cat.maxChildren,
      currentlyAssignedToReservationId: null,
      state: "available",
    };

    // Fail closed on dates: never offer a room before valid dates are chosen.
    if (validity !== "ok") return { ...base, state: validity };

    // Sellability (matches pms_assert_room_sellable + capacity model).
    if (room.is_active === false) return { ...base, state: "inactive" };
    if (room.housekeeping_status === "out_of_order") return { ...base, state: "out_of_order" };
    if (room.maintenance_blocked) return { ...base, state: "maintenance_block" };
    if (query.requireInspection && room.housekeeping_status !== "inspected") return { ...base, state: "not_inspected" };
    if (query.roomTypeId && cat.roomTypeId !== query.roomTypeId) return { ...base, state: "wrong_type" };

    // Capacity (real room_categories model): adults, children, total, min.
    if (adults != null && cat.maxAdults != null && adults > cat.maxAdults) return { ...base, state: "adult_capacity" };
    if (children != null && cat.maxChildren != null && children > cat.maxChildren) return { ...base, state: "child_capacity" };
    if (total != null && cat.maxOccupancy != null && total > cat.maxOccupancy) return { ...base, state: "total_capacity" };
    if (total != null && total > 0 && cat.minOccupancy != null && cat.minOccupancy > 0 && total < cat.minOccupancy) {
      return { ...base, state: "below_min" };
    }

    // Occupancy last.
    const conflicts = blocksForRoom(blocks, room.id, query);
    if (conflicts.length > 0) {
      return {
        ...base,
        state: "occupied",
        currentlyAssignedToReservationId: conflicts.length === 1 ? conflicts[0].reservation_id : null,
      };
    }
    return base;
  });
}

/** The rooms a selector may OFFER: exactly those with state === "available". */
export function selectableRoomOptions(options: readonly AvailableRoomOption[]): AvailableRoomOption[] {
  return options.filter((option) => option.state === "available");
}

/** Rooms to surface in a management-only "unavailable" section (never selectable). */
export function unavailableRoomOptions(options: readonly AvailableRoomOption[]): AvailableRoomOption[] {
  return options.filter((option) => option.state !== "available");
}

/** The resolved state of one room, or null when it is not in the set. */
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

/**
 * Client-only de-dup for multi-row physical assignment (groups): a room already
 * picked in ANOTHER unsaved row for an overlapping range is removed from this
 * row's choices. Server availability still excludes committed DB occupancy.
 */
export function excludePickedInOtherRows(
  options: readonly AvailableRoomOption[],
  otherRowSelections: ReadonlyArray<{ roomId: string; from: string; to: string }>,
  from: string,
  to: string,
): AvailableRoomOption[] {
  const blockedIds = new Set(
    otherRowSelections
      .filter((sel) => sel.roomId && stayOverlaps({ check_in: sel.from, check_out: sel.to }, from, to))
      .map((sel) => sel.roomId),
  );
  return options.map((option) =>
    blockedIds.has(option.id) && option.state === "available" ? { ...option, state: "occupied" } : option,
  );
}
