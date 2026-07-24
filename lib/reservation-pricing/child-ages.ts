// Authoritative child-age derivation for reservation pricing.
//
// The reservation stores only a child COUNT (`reservations.children`). The rate
// engine and the commercial resolver, however, price each child by AGE (age
// band + ordinal). Automatic pricing must therefore build real child inputs
// from authoritative occupant data — never send `children: []` and never invent
// an age.
//
// Priority (highest first), exactly as the task specifies:
//   1. Explicit child ages stored on reservation occupants (`age_at_checkin`)
//   2. Date of birth calculated against check-in
//   3. Explicit age values stored with the reservation (if the schema ever adds
//      them — passed via `reservationChildAges`)
//   4. A canonical configured fallback age — ONLY if one is explicitly provided
//      (the current rate engine defines none, so callers pass `null`)
//
// When ages remain unknown, the result reports `unknownCount > 0`. Automatic
// pricing callers must then block confirmation with a translated, actionable
// error (see `lib/commercial-pricing/errors.ts`) — they must NOT silently price
// the stay as if it had zero children.

export type ChildAgeSource = "occupant_age" | "occupant_dob" | "reservation_age" | "fallback";

export type OccupantAgeInput = {
  role?: string | null;
  ageAtCheckin?: number | null;
  dateOfBirth?: string | null;
};

export type DeriveChildAgesInput = {
  /** `reservations.children` — the receptionist-entered child count. */
  childCount: number;
  /** Stay check-in date (YYYY-MM-DD) for DOB→age computation. */
  checkIn: string;
  /** Occupant rows (stay_guests joined to guests) for this reservation. */
  occupants?: OccupantAgeInput[];
  /** Explicit reservation-level ages (priority 3) — absent in the current schema. */
  reservationChildAges?: number[] | null;
  /** Canonical fallback age (priority 4) — only when the config defines one. */
  fallbackChildAge?: number | null;
};

export type DeriveChildAgesResult = {
  /** Ages to feed the rate engine / resolver as `children: [{ age }]`. */
  children: { age: number }[];
  /** How many children had a determinable age. */
  knownCount: number;
  /** How many children still have no determinable age. */
  unknownCount: number;
  /** True when occupant records yield MORE child ages than the reservation's
   *  child count — a data mismatch the caller must surface (never silently
   *  price extra children or discard them). */
  countMismatch: boolean;
  /** The source used per resolved age, in the same order as `children`. */
  sources: ChildAgeSource[];
};

const CHILD_ROLES = new Set(["CHILD", "INFANT", "TEEN"]);

function isChildRole(role: string | null | undefined): boolean {
  return CHILD_ROLES.has(String(role ?? "").toUpperCase());
}

function validAge(value: number | null | undefined): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 130;
}

/** Full years old at `refDate` given an ISO `YYYY-MM-DD` birth date. */
export function ageFromDateOfBirth(dob: string | null | undefined, refDate: string): number | null {
  if (!dob || !refDate) return null;
  const born = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dob.slice(0, 10));
  const ref = /^(\d{4})-(\d{2})-(\d{2})$/.exec(refDate.slice(0, 10));
  if (!born || !ref) return null;
  const [by, bm, bd] = [Number(born[1]), Number(born[2]), Number(born[3])];
  const [ry, rm, rd] = [Number(ref[1]), Number(ref[2]), Number(ref[3])];
  let age = ry - by;
  if (rm < bm || (rm === bm && rd < bd)) age -= 1;
  return age >= 0 && age <= 130 ? age : null;
}

export function deriveReservationChildAges(input: DeriveChildAgesInput): DeriveChildAgesResult {
  const childCount = Number.isFinite(input.childCount) ? Math.max(0, Math.floor(input.childCount)) : 0;
  const children: { age: number }[] = [];
  const sources: ChildAgeSource[] = [];

  // Priority 1 + 2: occupant explicit age, else DOB → age. Only occupants that
  // are actually children (by role) contribute a child age — an adult's DOB is
  // never counted as a child.
  for (const occ of input.occupants ?? []) {
    if (!isChildRole(occ.role)) continue;
    if (validAge(occ.ageAtCheckin)) {
      children.push({ age: occ.ageAtCheckin as number });
      sources.push("occupant_age");
      continue;
    }
    const fromDob = ageFromDateOfBirth(occ.dateOfBirth, input.checkIn);
    if (fromDob != null) {
      children.push({ age: fromDob });
      sources.push("occupant_dob");
    }
    // A child-role occupant with neither age nor DOB stays unresolved and is
    // accounted for by the count reconciliation below.
  }

  // Priority 3: explicit reservation-level ages, only to top up missing ones.
  if (children.length < childCount && Array.isArray(input.reservationChildAges)) {
    for (const age of input.reservationChildAges) {
      if (children.length >= childCount) break;
      if (validAge(age)) {
        children.push({ age });
        sources.push("reservation_age");
      }
    }
  }

  // Ages actually determined from occupant/reservation data (never fallback).
  const knownCount = children.length;
  // More determinable child ages than the reservation's child count is a data
  // inconsistency — flag it so the caller can require a correction.
  const countMismatch = knownCount > childCount;

  // Occupant data is authoritative: if it already yields at least `childCount`
  // ages, use them and report zero unknown.
  if (knownCount >= childCount) {
    return { children, knownCount, unknownCount: 0, countMismatch, sources };
  }

  // Priority 4: fill the remainder with the configured fallback age, if any.
  if (validAge(input.fallbackChildAge)) {
    while (children.length < childCount) {
      children.push({ age: input.fallbackChildAge as number });
      sources.push("fallback");
    }
    return { children, knownCount, unknownCount: 0, countMismatch, sources };
  }

  return { children, knownCount, unknownCount: childCount - knownCount, countMismatch, sources };
}
