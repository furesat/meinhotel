// Occupancy-first reservation flow — the pure backbone (#15 / Part 10).
//
// The operator chooses adults + children FIRST; the occupant slots are derived
// from those counts (Primary/Adult 1, Adult 2, …, Child 1, Child 2, …). This
// module owns the integrity rules that must never be fudged in the UI:
//   - stable slot identity (a guest never jumps slots when another field changes);
//   - safe reconciliation when the counts change (a reduction surfaces the
//     removed occupant so the UI can confirm before discarding a selected guest);
//   - the child-age requirement for automatic commercial pricing (every child
//     needs a DOB or an age; the resolver never receives fabricated zero ages or
//     a count that disagrees with the occupants).
//
// Pure: no React, no DB. Age derivation reuses the canonical ageFromDateOfBirth.

import { ageFromDateOfBirth } from "@/lib/reservation-pricing/child-ages";

export type OccupantKind = "adult" | "child";

/** A derived slot. `key` is stable for a given (kind,index) so guest assignments
 *  never migrate between slots when an unrelated field re-renders. */
export type OccupantSlot = {
  key: string;
  kind: OccupantKind;
  /** 0-based position within its kind. */
  index: number;
  /** The first adult is the primary guest / payer / contact. */
  isPrimary: boolean;
};

/** The mutable per-slot data the UI binds to. */
export type SlotAssignment = {
  key: string;
  guestId?: string | null;
  /** ISO date of birth (child slots), when known. */
  dateOfBirth?: string | null;
  /** Explicit age at check-in (child slots), when DOB is unknown. */
  ageAtCheckin?: number | null;
  nationality?: string | null;
};

function clampCount(value: number, min: number): number {
  return Number.isFinite(value) && value >= min ? Math.floor(value) : min;
}

/** Derive the ordered occupant slots for a given occupancy. Adults come first
 *  (adult 0 = primary), then children. */
export function deriveOccupantSlots(adults: number, children: number): OccupantSlot[] {
  const adultCount = clampCount(adults, 1); // at least the primary guest
  const childCount = clampCount(children, 0);
  const slots: OccupantSlot[] = [];
  for (let index = 0; index < adultCount; index += 1) {
    slots.push({ key: `adult-${index}`, kind: "adult", index, isPrimary: index === 0 });
  }
  for (let index = 0; index < childCount; index += 1) {
    slots.push({ key: `child-${index}`, kind: "child", index, isPrimary: false });
  }
  return slots;
}

/** The accompanying occupant slots (everything except the primary / adult-0),
 *  optionally capped to a maximum (e.g. a form that supports N additional). */
export function accompanyingSlots(adults: number, children: number, max?: number): OccupantSlot[] {
  const rest = deriveOccupantSlots(adults, children).filter(
    (slot) => !(slot.kind === "adult" && slot.index === 0),
  );
  return max != null ? rest.slice(0, max) : rest;
}

export type ReconcileResult = {
  slots: OccupantSlot[];
  /** Assignments carried over to the new slot set (by stable key). */
  assignments: SlotAssignment[];
  /** Assignments dropped because the count shrank — surfaced so the UI can
   *  confirm before discarding a selected guest (never silent). */
  removed: SlotAssignment[];
};

/**
 * Reconcile existing assignments against a new occupancy. Kept assignments keep
 * their slot; removed ones (whose slot no longer exists) are returned separately
 * so the caller can confirm the loss. New slots start empty.
 */
export function reconcileAssignments(
  previous: readonly SlotAssignment[],
  adults: number,
  children: number,
): ReconcileResult {
  const slots = deriveOccupantSlots(adults, children);
  const validKeys = new Set(slots.map((slot) => slot.key));
  const byKey = new Map(previous.map((assignment) => [assignment.key, assignment]));
  const assignments = slots.map((slot) => byKey.get(slot.key) ?? { key: slot.key });
  const removed = previous.filter(
    (assignment) => !validKeys.has(assignment.key) && (assignment.guestId || assignment.dateOfBirth || assignment.ageAtCheckin != null),
  );
  return { slots, assignments, removed };
}

/** True when a removed slot actually held a selected guest (needs confirmation). */
export function removalNeedsConfirmation(removed: readonly SlotAssignment[]): boolean {
  return removed.some((assignment) => Boolean(assignment.guestId));
}

/** A child slot's age is known when it has a DOB or an explicit age. */
export function childAgeKnown(assignment: SlotAssignment): boolean {
  return Boolean(assignment.dateOfBirth) || (assignment.ageAtCheckin != null && assignment.ageAtCheckin >= 0);
}

/** Resolve a child slot's age at check-in (DOB preferred), or null when unknown. */
export function resolveChildAge(assignment: SlotAssignment, checkIn: string): number | null {
  if (assignment.dateOfBirth) {
    const derived = ageFromDateOfBirth(assignment.dateOfBirth, checkIn);
    if (derived != null) return derived;
  }
  if (assignment.ageAtCheckin != null && assignment.ageAtCheckin >= 0) return Math.floor(assignment.ageAtCheckin);
  return null;
}

export type ChildPricingAges = {
  ages: number[];
  unknownCount: number;
  /** Slot keys of children whose age is still missing (for targeted messaging). */
  unknownSlotKeys: string[];
};

/**
 * The child ages to feed the commercial pricing resolver. NEVER fabricates: an
 * unknown child age is reported, not defaulted to zero. The caller blocks
 * automatic price confirmation while `unknownCount > 0`.
 */
export function childPricingAges(
  slots: readonly OccupantSlot[],
  assignments: readonly SlotAssignment[],
  checkIn: string,
): ChildPricingAges {
  const byKey = new Map(assignments.map((assignment) => [assignment.key, assignment]));
  const ages: number[] = [];
  const unknownSlotKeys: string[] = [];
  for (const slot of slots) {
    if (slot.kind !== "child") continue;
    const assignment = byKey.get(slot.key) ?? { key: slot.key };
    const age = resolveChildAge(assignment, checkIn);
    if (age == null) unknownSlotKeys.push(slot.key);
    else ages.push(age);
  }
  return { ages, unknownCount: unknownSlotKeys.length, unknownSlotKeys };
}

export type OccupancyValidationInput = {
  adults: number;
  children: number;
  slots: readonly OccupantSlot[];
  assignments: readonly SlotAssignment[];
  /** When true, duplicate guest ids across slots are rejected. */
  forbidDuplicateGuests?: boolean;
};

export type OccupancyValidationError =
  | { code: "adult_count_mismatch" }
  | { code: "child_count_mismatch" }
  | { code: "no_primary" }
  | { code: "duplicate_guest"; guestId: string }
  | { code: "child_age_missing"; slotKey: string };

/**
 * Structural occupancy validation used at save time: the slot counts must match
 * the declared adults/children, exactly one primary must exist, guests must not
 * be double-selected (when policy forbids it), and every child needs an age for
 * automatic pricing. Returns all problems (empty = valid).
 */
export function validateOccupancy(input: OccupancyValidationInput): OccupancyValidationError[] {
  const errors: OccupancyValidationError[] = [];
  const adultSlots = input.slots.filter((slot) => slot.kind === "adult");
  const childSlots = input.slots.filter((slot) => slot.kind === "child");
  if (adultSlots.length !== clampCount(input.adults, 1)) errors.push({ code: "adult_count_mismatch" });
  if (childSlots.length !== clampCount(input.children, 0)) errors.push({ code: "child_count_mismatch" });
  if (!input.slots.some((slot) => slot.isPrimary)) errors.push({ code: "no_primary" });

  const byKey = new Map(input.assignments.map((assignment) => [assignment.key, assignment]));
  if (input.forbidDuplicateGuests) {
    const seen = new Set<string>();
    for (const slot of input.slots) {
      const guestId = byKey.get(slot.key)?.guestId;
      if (!guestId) continue;
      if (seen.has(guestId)) errors.push({ code: "duplicate_guest", guestId });
      seen.add(guestId);
    }
  }
  for (const slot of childSlots) {
    const assignment = byKey.get(slot.key) ?? { key: slot.key };
    if (!childAgeKnown(assignment)) errors.push({ code: "child_age_missing", slotKey: slot.key });
  }
  return errors;
}
