// Room blocks — date-ranged out-of-order / out-of-service periods.
//
// The housekeeping status "out_of_order" only says "broken right now" and, until
// now, also blocked every FUTURE booking of that room. A PMS needs periods:
// "room 204 is under renovation 1–14 October, reason: bathroom". A block
// removes the room from assignment for exactly those nights ([start, end),
// same convention as stays); out-of-order blocks also leave sellable inventory
// (occupancy, booking engine, ARI), out-of-service blocks only stop assignment.

export const ROOM_BLOCK_KINDS = ["out_of_order", "out_of_service"] as const;
/**
 * Kinds that take a room out of sellable inventory for the booking engine and
 * the ARI feed: out of order, and 'channel' — a booking imported over iCal
 * from Airbnb / Booking.com / … (Ferienwohnungen module; created by the sync,
 * never by hand, so it is not in ROOM_BLOCK_KINDS).
 */
export const INVENTORY_BLOCK_KINDS = ["out_of_order", "channel"] as const;
export type RoomBlockKind = (typeof ROOM_BLOCK_KINDS)[number];

export type RoomBlock = {
  id: string;
  room_id: string;
  start_date: string;
  end_date: string;
  kind: RoomBlockKind | string;
  reason: string | null;
  released_at?: string | null;
};

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export function isActiveBlock(block: Pick<RoomBlock, "released_at">): boolean {
  return !block.released_at;
}

/** [start, end) overlap with the stay window [from, to). */
export function blockOverlaps(block: Pick<RoomBlock, "start_date" | "end_date">, from: string, to: string): boolean {
  return block.start_date < to && block.end_date > from;
}

/** Room ids with an active block overlapping [from, to). */
export function blockedRoomIds(blocks: readonly RoomBlock[], from: string, to: string, kinds: readonly string[] = ROOM_BLOCK_KINDS): Set<string> {
  return new Set(
    blocks
      .filter((b) => isActiveBlock(b) && kinds.includes(b.kind) && blockOverlaps(b, from, to))
      .map((b) => b.room_id),
  );
}

/** Rooms out of inventory (out-of-order blocks only) on one night. */
export function outOfOrderRoomIdsOn(blocks: readonly RoomBlock[], date: string): Set<string> {
  const next = new Date(`${date}T00:00:00Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  return blockedRoomIds(blocks, date, next.toISOString().slice(0, 10), ["out_of_order"]);
}

export type RoomBlockInput = {
  roomId: string;
  startDate: string;
  endDate: string;
  kind: string;
  reason: string;
};

export type RoomBlockError = "room_required" | "dates_invalid" | "in_past" | "kind_invalid" | "reason_required" | "too_long";

/** Validate a new block. Past-only blocks are pointless; >1 year is a typo. */
export function validateRoomBlock(input: RoomBlockInput, today: string): RoomBlockError | null {
  if (!input.roomId) return "room_required";
  if (!ISO_DATE.test(input.startDate) || !ISO_DATE.test(input.endDate) || input.endDate <= input.startDate) return "dates_invalid";
  if (input.endDate <= today) return "in_past";
  if (!(ROOM_BLOCK_KINDS as readonly string[]).includes(input.kind)) return "kind_invalid";
  if (!input.reason.trim()) return "reason_required";
  const days = (Date.parse(`${input.endDate}T00:00:00Z`) - Date.parse(`${input.startDate}T00:00:00Z`)) / 86_400_000;
  if (days > 366) return "too_long";
  return null;
}

/** Active out-of-order / channel-booked ranges per room — the inventory feed (booking engine, ARI). */
export function outOfOrderRangesByRoom(blocks: readonly RoomBlock[]): Map<string, { start: string; end: string }[]> {
  const map = new Map<string, { start: string; end: string }[]>();
  for (const b of blocks) {
    if (!isActiveBlock(b) || !(INVENTORY_BLOCK_KINDS as readonly string[]).includes(b.kind)) continue;
    const list = map.get(b.room_id) ?? [];
    list.push({ start: b.start_date, end: b.end_date });
    map.set(b.room_id, list);
  }
  return map;
}

/**
 * The block a room card should show: the one covering `today`, else the
 * earliest upcoming one. Released blocks are ignored.
 */
export function currentOrNextBlock(blocks: readonly RoomBlock[], roomId: string, today: string): RoomBlock | null {
  const mine = blocks
    .filter((b) => b.room_id === roomId && isActiveBlock(b) && b.end_date > today)
    .sort((a, b) => a.start_date.localeCompare(b.start_date));
  return mine.find((b) => b.start_date <= today) ?? mine[0] ?? null;
}

/** Active blocks per room that overlap the visible timeline window [first, last]. */
export function blocksByRoomInView(blocks: readonly RoomBlock[], dates: readonly string[]): Map<string, RoomBlock[]> {
  const map = new Map<string, RoomBlock[]>();
  if (!dates.length) return map;
  const first = dates[0];
  const last = dates[dates.length - 1];
  for (const b of blocks) {
    if (!isActiveBlock(b) || b.start_date > last || b.end_date <= first) continue;
    const list = map.get(b.room_id) ?? [];
    list.push(b);
    map.set(b.room_id, list);
  }
  return map;
}
