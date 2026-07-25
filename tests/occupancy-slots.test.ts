import test from "node:test";
import assert from "node:assert/strict";
import {
  accompanyingSlots,
  childAgeKnown,
  childPricingAges,
  deriveOccupantSlots,
  reconcileAssignments,
  removalNeedsConfirmation,
  resolveChildAge,
  validateOccupancy,
  type SlotAssignment,
} from "../lib/front-office/occupancy-slots";

// Occupancy-first backbone (#15 / Part 10): slot derivation, safe reconciliation,
// and the child-age/pricing integrity rules.

test("adults=3, children=2 derives five slots: primary + 2 adults + 2 children", () => {
  const slots = deriveOccupantSlots(3, 2);
  assert.equal(slots.length, 5);
  assert.deepEqual(slots.map((s) => s.key), ["adult-0", "adult-1", "adult-2", "child-0", "child-1"]);
  assert.equal(slots[0].isPrimary, true);
  assert.equal(slots.filter((s) => s.isPrimary).length, 1);
  assert.equal(slots.filter((s) => s.kind === "child").length, 2);
});

test("accompanyingSlots excludes the primary and caps to the form limit", () => {
  // adults=3, children=2 → accompanying = adult-1, adult-2, child-0, child-1 (4).
  assert.deepEqual(accompanyingSlots(3, 2).map((s) => s.key), ["adult-1", "adult-2", "child-0", "child-1"]);
  // Primary only → no accompanying slots.
  assert.deepEqual(accompanyingSlots(1, 0), []);
  // Cap at 4: adults=5, children=2 → 6 accompanying, capped to 4.
  assert.equal(accompanyingSlots(5, 2, 4).length, 4);
});

test("at least one adult (primary) always exists", () => {
  assert.equal(deriveOccupantSlots(0, 0).length, 1);
  assert.equal(deriveOccupantSlots(0, 0)[0].isPrimary, true);
});

test("stable slot keys: a guest never migrates when another count changes", () => {
  const previous: SlotAssignment[] = [
    { key: "adult-0", guestId: "primary" },
    { key: "adult-1", guestId: "adult-two" },
    { key: "child-0", dateOfBirth: "2018-01-01" },
  ];
  // Add a child → existing assignments keep their keys.
  const result = reconcileAssignments(previous, 2, 2);
  assert.equal(result.assignments.find((a) => a.key === "adult-0")?.guestId, "primary");
  assert.equal(result.assignments.find((a) => a.key === "adult-1")?.guestId, "adult-two");
  assert.equal(result.assignments.find((a) => a.key === "child-0")?.dateOfBirth, "2018-01-01");
  assert.ok(result.slots.some((s) => s.key === "child-1"));
  assert.equal(result.removed.length, 0);
});

test("reducing occupancy surfaces the removed occupant for confirmation", () => {
  const previous: SlotAssignment[] = [
    { key: "adult-0", guestId: "primary" },
    { key: "adult-1", guestId: "adult-two" },
    { key: "adult-2", guestId: "adult-three" },
  ];
  const result = reconcileAssignments(previous, 2, 0); // drop adult 3
  assert.deepEqual(result.removed.map((a) => a.guestId), ["adult-three"]);
  assert.equal(removalNeedsConfirmation(result.removed), true);
  // The surviving guests are preserved.
  assert.equal(result.assignments.find((a) => a.key === "adult-0")?.guestId, "primary");
  assert.equal(result.assignments.find((a) => a.key === "adult-1")?.guestId, "adult-two");
});

test("an empty removed slot needs no confirmation", () => {
  const previous: SlotAssignment[] = [{ key: "adult-0", guestId: "primary" }, { key: "adult-1" }];
  const result = reconcileAssignments(previous, 1, 0);
  assert.equal(result.removed.length, 0, "an empty slot is not a data loss");
  assert.equal(removalNeedsConfirmation(result.removed), false);
});

test("child age: DOB derives age, explicit age is used, unknown stays null", () => {
  assert.equal(resolveChildAge({ key: "child-0", dateOfBirth: "2016-07-01" }, "2026-07-01"), 10);
  assert.equal(resolveChildAge({ key: "child-0", ageAtCheckin: 6 }, "2026-07-01"), 6);
  assert.equal(resolveChildAge({ key: "child-0" }, "2026-07-01"), null);
  assert.equal(childAgeKnown({ key: "child-0" }), false);
  assert.equal(childAgeKnown({ key: "child-0", ageAtCheckin: 0 }), true);
});

test("child pricing ages never fabricate: unknowns are reported, not zeroed", () => {
  const slots = deriveOccupantSlots(2, 2);
  const assignments: SlotAssignment[] = [
    { key: "child-0", dateOfBirth: "2018-07-01" },
    { key: "child-1" }, // unknown
  ];
  const result = childPricingAges(slots, assignments, "2026-07-01");
  assert.deepEqual(result.ages, [8]);
  assert.equal(result.unknownCount, 1);
  assert.deepEqual(result.unknownSlotKeys, ["child-1"]);
});

test("validateOccupancy: count agreement, primary, duplicates, child ages", () => {
  const slots = deriveOccupantSlots(2, 1);
  const good: SlotAssignment[] = [
    { key: "adult-0", guestId: "p" },
    { key: "adult-1", guestId: "a2" },
    { key: "child-0", ageAtCheckin: 5 },
  ];
  assert.deepEqual(validateOccupancy({ adults: 2, children: 1, slots, assignments: good, forbidDuplicateGuests: true }), []);

  // child without age → child_age_missing.
  const noAge: SlotAssignment[] = [{ key: "adult-0", guestId: "p" }, { key: "adult-1" }, { key: "child-0" }];
  const errs = validateOccupancy({ adults: 2, children: 1, slots, assignments: noAge });
  assert.ok(errs.some((e) => e.code === "child_age_missing" && e.slotKey === "child-0"));

  // duplicate guest across slots.
  const dup: SlotAssignment[] = [{ key: "adult-0", guestId: "p" }, { key: "adult-1", guestId: "p" }, { key: "child-0", ageAtCheckin: 5 }];
  const dupErrs = validateOccupancy({ adults: 2, children: 1, slots, assignments: dup, forbidDuplicateGuests: true });
  assert.ok(dupErrs.some((e) => e.code === "duplicate_guest"));

  // count mismatch: declared 3 adults but only 2 adult slots.
  const mismatch = validateOccupancy({ adults: 3, children: 1, slots, assignments: good });
  assert.ok(mismatch.some((e) => e.code === "adult_count_mismatch"));
});
