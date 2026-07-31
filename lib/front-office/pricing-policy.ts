// Settings-driven pricing policy + the canonical primary STAY nationality.
//
// Two pure readers used by the trusted pricing path:
//
// 1. `readPricingPolicy` brings three previously-dead hotel definitions to life
//    (Settings → Reservation → Defaults): `resManualPriceActive`,
//    `resDisableManualPrice` and `resManualPriceReasonRequired`. A manual price
//    is a deliberate override of the derived commercial price, so it is only
//    offered when the hotel explicitly allows it — never as a silent fallback
//    when automatic pricing fails.
//
// 2. `resolvePrimaryStayNationality` picks the nationality that drives contract
//    selection. The RESERVATION's stay context (reservation_occupants adult-0)
//    wins; the guest profile is only a legacy fallback for reservations created
//    before occupant context existed. A guest whose passport says TR can stay on
//    a DE-scoped contract, and the reservation must be priced by the stay.

function asObject(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

export type PricingPolicy = {
  /** A manual price may be entered at all (resManualPriceActive, not disabled). */
  manualPriceAllowed: boolean;
  /** A reason must accompany a manual price (resManualPriceReasonRequired). */
  manualPriceReasonRequired: boolean;
};

export const EMPTY_PRICING_POLICY: PricingPolicy = {
  manualPriceAllowed: false,
  manualPriceReasonRequired: false,
};

/**
 * Read the manual-price policy. Fails CLOSED: a hotel that has never configured
 * these settings does NOT allow a manual price, so an operator can never quietly
 * bypass the commercial price by typing a number.
 */
export function readPricingPolicy(settings: unknown): PricingPolicy {
  const defaults = asObject(asObject(asObject(settings).hotelDefinition).reservationDefaults);
  const active = defaults.resManualPriceActive === true;
  const disabled = defaults.resDisableManualPrice === true;
  return {
    manualPriceAllowed: active && !disabled,
    manualPriceReasonRequired: defaults.resManualPriceReasonRequired === true,
  };
}

export type StayNationalityOccupant = {
  slotKey: string;
  role?: string | null;
  nationality?: string | null;
};

/**
 * The nationality the resolver must use for contract scoping: the primary
 * occupant's STAY nationality (adult-0 / role 'primary'), falling back to the
 * guest profile only when no occupant context carries one.
 */
export function resolvePrimaryStayNationality(
  occupants: readonly StayNationalityOccupant[],
  guestProfileNationality: string | null | undefined,
): string | null {
  const primary =
    occupants.find((o) => o.slotKey === "adult-0") ??
    occupants.find((o) => (o.role ?? "").toLowerCase() === "primary");
  const stay = (primary?.nationality ?? "").trim();
  if (stay) return stay;
  const profile = (guestProfileNationality ?? "").trim();
  return profile || null;
}
