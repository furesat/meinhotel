// The ONE canonical definition of which statuses hold a physical room, SOURCE-
// AWARE. Imported by reservation-draft (conflict preview) and room-availability
// (selectable-room resolution) so overlap semantics never diverge.
//
// The two occupancy sources use different vocabularies, verified against the
// schema:
//   - reservations.status  ∈ inquiry | confirmed | checked_in | checked_out |
//                             cancelled | no_show   → blocking: confirmed, checked_in
//   - room_stays.status    ∈ reserved | in_house | departed | cancelled |
//                             no_show | archived    → blocking: reserved, in_house
// room_stays is the authoritative occupancy source (the DB exclusion constraint
// keys on status in ('reserved','in_house')); reservations rows are reconciled
// only for transitional records not yet represented as a room_stay.

export const BLOCKING_RESERVATION_STATUSES: ReadonlySet<string> = new Set(["confirmed", "checked_in"]);
export const BLOCKING_ROOM_STAY_STATUSES: ReadonlySet<string> = new Set(["reserved", "in_house"]);

export type OccupancySource = "reservation" | "room_stay";

export function isBlockingReservationStatus(status: string): boolean {
  return BLOCKING_RESERVATION_STATUSES.has(status);
}

/** Source-aware: does this occupancy record hold its room in inventory? */
export function isBlockingOccupancy(status: string, source: OccupancySource): boolean {
  return source === "room_stay"
    ? BLOCKING_ROOM_STAY_STATUSES.has(status)
    : BLOCKING_RESERVATION_STATUSES.has(status);
}
