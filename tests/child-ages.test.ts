import test from "node:test";
import assert from "node:assert/strict";
import {
  deriveReservationChildAges,
  ageFromDateOfBirth,
} from "../lib/reservation-pricing/child-ages";
import { classifyGuests, validateRoomCapacity } from "../lib/rate-engine/guest-utils";
import type { AgeBand, RoomType } from "../lib/rate-engine/types";

const CHECK_IN = "2026-07-01";

test("no children yields empty child input with no unknowns", () => {
  const r = deriveReservationChildAges({ childCount: 0, checkIn: CHECK_IN, occupants: [] });
  assert.deepEqual(r.children, []);
  assert.equal(r.unknownCount, 0);
  assert.equal(r.knownCount, 0);
});

test("one infant occupant resolves from explicit age", () => {
  const r = deriveReservationChildAges({
    childCount: 1,
    checkIn: CHECK_IN,
    occupants: [{ role: "INFANT", ageAtCheckin: 1 }],
  });
  assert.deepEqual(r.children, [{ age: 1 }]);
  assert.equal(r.unknownCount, 0);
  assert.deepEqual(r.sources, ["occupant_age"]);
});

test("one small child occupant resolves from explicit age", () => {
  const r = deriveReservationChildAges({
    childCount: 1,
    checkIn: CHECK_IN,
    occupants: [{ role: "CHILD", ageAtCheckin: 5 }],
  });
  assert.deepEqual(r.children, [{ age: 5 }]);
  assert.equal(r.unknownCount, 0);
});

test("one older child occupant resolves from explicit age", () => {
  const r = deriveReservationChildAges({
    childCount: 1,
    checkIn: CHECK_IN,
    occupants: [{ role: "TEEN", ageAtCheckin: 15 }],
  });
  assert.deepEqual(r.children, [{ age: 15 }]);
  assert.equal(r.unknownCount, 0);
});

test("multiple children resolve in occupant order", () => {
  const r = deriveReservationChildAges({
    childCount: 2,
    checkIn: CHECK_IN,
    occupants: [
      { role: "CHILD", ageAtCheckin: 4 },
      { role: "TEEN", ageAtCheckin: 14 },
    ],
  });
  assert.deepEqual(r.children, [{ age: 4 }, { age: 14 }]);
  assert.equal(r.unknownCount, 0);
});

test("date of birth is used when explicit age is absent", () => {
  const r = deriveReservationChildAges({
    childCount: 1,
    checkIn: CHECK_IN,
    occupants: [{ role: "CHILD", ageAtCheckin: null, dateOfBirth: "2018-06-01" }],
  });
  assert.deepEqual(r.children, [{ age: 8 }]);
  assert.deepEqual(r.sources, ["occupant_dob"]);
});

test("age from DOB does not count an unreached birthday", () => {
  // Born 2018-12-31, check-in 2026-07-01 → 7 (8th birthday not yet reached).
  assert.equal(ageFromDateOfBirth("2018-12-31", "2026-07-01"), 7);
  // Born 2018-06-30, check-in 2026-07-01 → 8 (birthday just passed).
  assert.equal(ageFromDateOfBirth("2018-06-30", "2026-07-01"), 8);
});

test("adult occupant DOB is never counted as a child age", () => {
  const r = deriveReservationChildAges({
    childCount: 1,
    checkIn: CHECK_IN,
    // An accompanying adult with a young-looking DOB must not become a child.
    occupants: [{ role: "PRIMARY", dateOfBirth: "2019-01-01" }],
  });
  assert.deepEqual(r.children, []);
  assert.equal(r.unknownCount, 1);
});

test("unknown child age is reported, not priced as zero children", () => {
  const r = deriveReservationChildAges({
    childCount: 2,
    checkIn: CHECK_IN,
    occupants: [{ role: "CHILD", ageAtCheckin: 5 }],
  });
  assert.deepEqual(r.children, [{ age: 5 }]);
  assert.equal(r.knownCount, 1);
  assert.equal(r.unknownCount, 1);
});

test("no occupant data with children leaves every age unknown", () => {
  const r = deriveReservationChildAges({ childCount: 2, checkIn: CHECK_IN, occupants: [] });
  assert.deepEqual(r.children, []);
  assert.equal(r.unknownCount, 2);
  assert.equal(r.countMismatch, false);
});

test("more occupant child ages than the reservation count is a data mismatch", () => {
  const r = deriveReservationChildAges({
    childCount: 1,
    checkIn: CHECK_IN,
    occupants: [
      { role: "CHILD", ageAtCheckin: 5 },
      { role: "CHILD", ageAtCheckin: 8 },
    ],
  });
  assert.equal(r.knownCount, 2);
  assert.equal(r.countMismatch, true);
});

test("matching occupant child ages report no mismatch", () => {
  const r = deriveReservationChildAges({
    childCount: 2,
    checkIn: CHECK_IN,
    occupants: [
      { role: "CHILD", ageAtCheckin: 5 },
      { role: "CHILD", ageAtCheckin: 8 },
    ],
  });
  assert.equal(r.countMismatch, false);
  assert.equal(r.unknownCount, 0);
});

test("a configured fallback age fills unknowns and is flagged as fallback", () => {
  const r = deriveReservationChildAges({
    childCount: 1,
    checkIn: CHECK_IN,
    occupants: [],
    fallbackChildAge: 6,
  });
  assert.deepEqual(r.children, [{ age: 6 }]);
  assert.equal(r.unknownCount, 0);
  assert.equal(r.knownCount, 0);
  assert.deepEqual(r.sources, ["fallback"]);
});

test("reservation-level explicit ages top up missing occupant ages", () => {
  const r = deriveReservationChildAges({
    childCount: 2,
    checkIn: CHECK_IN,
    occupants: [{ role: "CHILD", ageAtCheckin: 5 }],
    reservationChildAges: [9],
  });
  assert.deepEqual(r.children, [{ age: 5 }, { age: 9 }]);
  assert.equal(r.unknownCount, 0);
  assert.deepEqual(r.sources, ["occupant_age", "reservation_age"]);
});

const AGE_BANDS: AgeBand[] = [
  { id: "inf", name: "Infant", min_age: 0, max_age: 2, guest_type: "infant", counts_as_occupant: false, counts_as_adult: false },
  { id: "chi", name: "Child", min_age: 3, max_age: 12, guest_type: "child", counts_as_occupant: true, counts_as_adult: false },
  { id: "tee", name: "Teen", min_age: 13, max_age: 17, guest_type: "teen", counts_as_occupant: true, counts_as_adult: false },
  { id: "adu", name: "Adult", min_age: 18, max_age: 99, guest_type: "adult", counts_as_occupant: true, counts_as_adult: true },
];

const ROOM: RoomType = {
  id: "rt", hotel_id: "h", name: "Std", standard_occupancy: 2, max_adults: 2,
  max_children: 1, max_total: 3, max_infants: 1, allows_extra_bed: true, extra_bed_price_cents: 2000,
};

test("children exceeding room capacity are rejected by the capacity guard", () => {
  const derived = deriveReservationChildAges({
    childCount: 2,
    checkIn: CHECK_IN,
    occupants: [
      { role: "CHILD", ageAtCheckin: 5 },
      { role: "CHILD", ageAtCheckin: 7 },
    ],
  });
  const guests = classifyGuests(AGE_BANDS, 1, derived.children);
  assert.throws(() => validateRoomCapacity(ROOM, guests), /maximum 1 children/);
});
