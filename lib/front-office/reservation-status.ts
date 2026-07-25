// The ONE canonical definition of which reservation statuses hold a physical
// room. Imported by reservation-draft (conflict detection) and room-availability
// (selectable-room resolution) so overlap semantics can never diverge between
// two modules.
//
// Blocking: a confirmed or checked-in reservation occupies its room.
// Non-blocking: inquiry/option (does not hold inventory in this model),
// cancelled, no_show and checked_out have all released the room.

export const BLOCKING_RESERVATION_STATUSES: ReadonlySet<string> = new Set(["confirmed", "checked_in"]);

export function isBlockingReservationStatus(status: string): boolean {
  return BLOCKING_RESERVATION_STATUSES.has(status);
}
