// Reservation defaults — reads the "reservationDefaults" group of the hotel
// definition settings (Settings → Reservation → Default values) and pre-fills a
// NEW reservation form with them. Keeps the settings and the create forms in
// sync from one place, mirroring guest-requirements.ts.

export type ReservationDefaults = {
  boardTypeId: string | null;
  rateTypeId: string | null;
  agencyId: string | null;
  marketId: string | null;
  segmentId: string | null;
  sourceId: string | null;
  adults: number | null;
};

export const EMPTY_RESERVATION_DEFAULTS: ReservationDefaults = {
  boardTypeId: null,
  rateTypeId: null,
  agencyId: null,
  marketId: null,
  segmentId: null,
  sourceId: null,
  adults: null,
};

function asObject(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function str(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function int(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() && Number.isFinite(Number(value))) return Number(value);
  return null;
}

/** Extract the reservation default values from a hotel's `settings` JSON. */
export function readReservationDefaults(settings: unknown): ReservationDefaults {
  const res = asObject(asObject(asObject(settings).hotelDefinition).reservationDefaults);
  const adults = int(res.resDefAdults);
  return {
    boardTypeId: str(res.resDefBoardTypeId),
    rateTypeId: str(res.resDefRateTypeId),
    agencyId: str(res.resDefAgencyId),
    marketId: str(res.resDefMarket),
    segmentId: str(res.resDefSegment),
    sourceId: str(res.resDefSource),
    adults: adults != null && adults > 0 ? adults : null,
  };
}

// ── Required classification fields (Settings → Reservation → Required) ────────

export type ReservationRequirements = {
  market: boolean;
  segment: boolean;
  source: boolean;
  names: boolean;
};

export const EMPTY_RESERVATION_REQUIREMENTS: ReservationRequirements = {
  market: false,
  segment: false,
  source: false,
  names: false,
};

/** Extract which reservation fields are mandatory from a hotel's settings. */
export function readReservationRequirements(settings: unknown): ReservationRequirements {
  const req = asObject(asObject(asObject(settings).hotelDefinition).reservationRequired);
  const on = (key: string) => req[key] === true;
  return {
    market: on("resReqMarket"),
    segment: on("resReqSegment"),
    source: on("resReqSource"),
    names: on("resReqNames"),
  };
}

export function anyReservationRequirement(req: ReservationRequirements): boolean {
  return req.market || req.segment || req.source || req.names;
}

// ── Behaviour rules (Settings → Reservation → Other rules) ────────────────────

export type ReservationRules = {
  /** resCatchDuplicate: block a second reservation for the same guest on overlapping dates. */
  catchDuplicate: boolean;
};

export const EMPTY_RESERVATION_RULES: ReservationRules = {
  catchDuplicate: false,
};

/** Extract the enforced behaviour toggles from a hotel's settings. */
export function readReservationRules(settings: unknown): ReservationRules {
  const other = asObject(asObject(asObject(settings).hotelDefinition).reservationOther);
  return {
    catchDuplicate: other.resCatchDuplicate === true,
  };
}

// ── Cancellation policy (Settings → Reservation → Other rules) ────────────────

export const CANCEL_ROOM_STATUSES = ["dirty", "clean", "inspected", "keep"] as const;
export type CancelRoomStatus = (typeof CANCEL_ROOM_STATUSES)[number];

export type CancellationPolicy = {
  /** resDefaultCancelReasonRequired: a typed reason must be picked when cancelling. */
  reasonRequired: boolean;
  /** resRoomStatusAfterCancel: housekeeping status to set on the freed room. */
  roomStatusAfterCancel: CancelRoomStatus;
};

export const EMPTY_CANCELLATION_POLICY: CancellationPolicy = {
  reasonRequired: false,
  roomStatusAfterCancel: "keep",
};

/** Extract the cancellation behaviour from a hotel's settings. */
export function readCancellationPolicy(settings: unknown): CancellationPolicy {
  const other = asObject(asObject(asObject(settings).hotelDefinition).reservationOther);
  const status = other.resRoomStatusAfterCancel;
  return {
    reasonRequired: other.resDefaultCancelReasonRequired === true,
    roomStatusAfterCancel: CANCEL_ROOM_STATUSES.includes(status as CancelRoomStatus)
      ? (status as CancelRoomStatus)
      : "keep",
  };
}
