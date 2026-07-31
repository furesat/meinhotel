// The ONE quick-create pricing intent shape, built the same way on both sides.
//
// The preview (browser → previewReservationPricing) and the commit (server →
// resolveQuoteForNewReservation) must resolve the SAME contract and the SAME
// total, which means they must agree on every scoping input — above all the
// primary occupant's STAY nationality. Building both from this single pure
// function is what makes that structural rather than a coincidence.

export type QuickCreateOccupantEntry = {
  slotKey: string;
  kind: "adult" | "child";
  ageAtCheckin?: number | null;
  dateOfBirth?: string | null;
  nationality?: string | null;
};

export type QuickCreatePricingState = {
  checkIn: string;
  checkOut: string;
  roomId: string | null;
  adults: number;
  children: number;
  /** Accompanying slots (adult-1…, child-0…) from the occupants section. */
  occupantEntries: QuickCreateOccupantEntry[];
  /** Adult 1's stay nationality, as chosen in the primary guest picker. */
  primaryNationality: string | null;
};

export type QuickCreatePricingOccupant = {
  slotKey: string;
  kind: "adult" | "child";
  ageAtCheckin: number | null;
  dateOfBirth: string | null;
  nationality: string | null;
};

/**
 * The full occupant slot list for pricing: adult-0 carrying the primary STAY
 * nationality, then every accompanying slot. Used verbatim by the preview intent
 * and by the server-side commit intent.
 */
export function quickCreatePricingOccupants(state: QuickCreatePricingState): QuickCreatePricingOccupant[] {
  const primaryNationality = (state.primaryNationality ?? "").trim() || null;
  return [
    { slotKey: "adult-0", kind: "adult", ageAtCheckin: null, dateOfBirth: null, nationality: primaryNationality },
    ...state.occupantEntries.map((entry) => ({
      slotKey: entry.slotKey,
      kind: entry.kind,
      ageAtCheckin: entry.ageAtCheckin ?? null,
      dateOfBirth: entry.dateOfBirth ?? null,
      nationality: (entry.nationality ?? "").trim() || null,
    })),
  ];
}

/** The preview intent for the quick-create dialog (no commercial refs on the
 *  quick form — those live on the full reservation form). */
export function buildQuickCreatePreviewIntent(state: QuickCreatePricingState) {
  return {
    checkIn: state.checkIn,
    checkOut: state.checkOut,
    roomId: state.roomId,
    adults: state.adults,
    children: state.children,
    occupants: quickCreatePricingOccupants(state),
  };
}
