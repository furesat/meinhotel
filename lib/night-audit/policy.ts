// Night-audit policy — reads the "dayEnd" and "housekeeping" groups of the hotel
// definition settings (Settings → Hotel definitions → Day end / Housekeeping) so
// the audit honours what the hotel configured. Mirrors reservation-defaults.ts.

export const EXPECTED_ARRIVAL_ACTIONS = ["keep", "noShow", "cancel"] as const;
export type ExpectedArrivalAction = (typeof EXPECTED_ARRIVAL_ACTIONS)[number];

export const DAY_END_ROOM_STATUSES = ["dirty", "clean", "inspected"] as const;
export type DayEndRoomStatus = (typeof DAY_END_ROOM_STATUSES)[number];

export type NightAuditPolicy = {
  /** deExpectedArrivalStatus: what happens to guests who never arrived. */
  expectedArrivalAction: ExpectedArrivalAction;
  /** deRoomPriceZeroStop: an in-house night with a zero room price blocks the audit. */
  stopOnZeroRoomPrice: boolean;
  /** deDayEndPosOpenTableControl: open POS checks block the audit. */
  stopOnOpenPosChecks: boolean;
  /** deExtendNotCheckedOutInhouse: overdue departures are extended by one night instead of blocking. */
  allowOverdueDepartures: boolean;
  /** deUpdateNotCheckedInReservations: with "keep", a no-show's arrival moves to the next day. */
  rollPendingArrivals: boolean;
  /** deCheckoutFoliosControl: a checked-out folio with an open balance blocks the audit. */
  checkCheckoutFolios: boolean;
  /** hkMarkAllDirtyAtDayEnd: occupied rooms get a new housekeeping status. */
  markOccupiedRooms: boolean;
  /** hkDayEndOccupiedRoomStatus: that status (default dirty). */
  occupiedRoomStatus: DayEndRoomStatus;
};

export const DEFAULT_NIGHT_AUDIT_POLICY: NightAuditPolicy = {
  expectedArrivalAction: "keep",
  stopOnZeroRoomPrice: false,
  stopOnOpenPosChecks: false,
  allowOverdueDepartures: false,
  rollPendingArrivals: false,
  checkCheckoutFolios: false,
  markOccupiedRooms: false,
  occupiedRoomStatus: "dirty",
};

function asObject(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function pick<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return typeof value === "string" && (allowed as readonly string[]).includes(value) ? (value as T) : fallback;
}

/** Extract the night-audit policy from a hotel's `settings` JSON. */
export function readNightAuditPolicy(settings: unknown): NightAuditPolicy {
  const definition = asObject(asObject(settings).hotelDefinition);
  const dayEnd = asObject(definition.dayEnd);
  const hk = asObject(definition.housekeeping);
  return {
    expectedArrivalAction: pick(dayEnd.deExpectedArrivalStatus, EXPECTED_ARRIVAL_ACTIONS, "keep"),
    stopOnZeroRoomPrice: dayEnd.deRoomPriceZeroStop === true,
    stopOnOpenPosChecks: dayEnd.deDayEndPosOpenTableControl === true,
    allowOverdueDepartures: dayEnd.deExtendNotCheckedOutInhouse === true,
    rollPendingArrivals: dayEnd.deUpdateNotCheckedInReservations === true,
    checkCheckoutFolios: dayEnd.deCheckoutFoliosControl === true,
    markOccupiedRooms: hk.hkMarkAllDirtyAtDayEnd === true,
    occupiedRoomStatus: pick(hk.hkDayEndOccupiedRoomStatus, DAY_END_ROOM_STATUSES, "dirty"),
  };
}

/**
 * deOptionsNotEditable: once the hotel locks its day-end options, only the
 * owner may change the "dayEnd" settings group (including lifting the lock).
 */
export function dayEndSettingsLocked(settings: unknown, role: string | null | undefined): boolean {
  const dayEnd = asObject(asObject(asObject(settings).hotelDefinition).dayEnd);
  return dayEnd.deOptionsNotEditable === true && role !== "owner";
}
