// Reservation defaults — reads the "reservationDefaults" group of the hotel
// definition settings (Settings → Reservation → Default values) and pre-fills a
// NEW reservation form with them. Keeps the settings and the create forms in
// sync from one place, mirroring guest-requirements.ts.

export type ReservationDefaults = {
  boardTypeId: string | null;
  rateTypeId: string | null;
  agencyId: string | null;
  adults: number | null;
};

export const EMPTY_RESERVATION_DEFAULTS: ReservationDefaults = {
  boardTypeId: null,
  rateTypeId: null,
  agencyId: null,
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
    adults: adults != null && adults > 0 ? adults : null,
  };
}
