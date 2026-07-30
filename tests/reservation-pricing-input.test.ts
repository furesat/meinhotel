import test from "node:test";
import assert from "node:assert/strict";
import {
  buildReservationPricingInput,
  type ReservationPricingIntent,
  type PricingOccupant,
} from "../lib/reservation-pricing/pricing-input";

// The canonical reservation → resolver input builder: child ages come only from
// persisted occupant context, missing ages are blocked with the exact slot named,
// and required facts (room type) are enforced before the resolver ever runs.

function occ(over: Partial<PricingOccupant>): PricingOccupant {
  return { slotKey: "child-0", kind: "child", ageAtCheckin: null, dateOfBirth: null, ...over };
}

function intent(over: Partial<ReservationPricingIntent> = {}): ReservationPricingIntent {
  return {
    hotelId: "hotel-a",
    hotelCurrency: "EUR",
    requestDate: "2026-01-01",
    checkIn: "2026-06-01",
    checkOut: "2026-06-03",
    roomTypeId: "rt-1",
    adults: 2,
    children: 0,
    occupants: [],
    ...over,
  };
}

test("adults-only stay builds an input with no child ages", () => {
  const r = buildReservationPricingInput(intent({ adults: 2, children: 0 }));
  assert.equal(r.ok, true);
  if (r.ok) {
    assert.equal(r.built.input.adults, 2);
    assert.deepEqual(r.built.input.childAges, []);
    assert.equal(r.built.input.roomTypeId, "rt-1");
  }
});

test("child ages come from occupant age_at_checkin, in stable slot order", () => {
  const r = buildReservationPricingInput(intent({
    children: 2,
    occupants: [
      occ({ slotKey: "child-1", ageAtCheckin: 9 }),
      occ({ slotKey: "child-0", ageAtCheckin: 4 }),
    ],
  }));
  assert.equal(r.ok, true);
  if (r.ok) {
    assert.deepEqual(r.built.childAges, [4, 9], "ordered child-0 then child-1 (ordinal = index+1)");
    assert.deepEqual(r.built.childAgeBySlot, [
      { slotKey: "child-0", age: 4 },
      { slotKey: "child-1", age: 9 },
    ]);
  }
});

test("a child age is derived from date of birth when no explicit age is stored", () => {
  const r = buildReservationPricingInput(intent({
    children: 1,
    checkIn: "2026-06-01",
    occupants: [occ({ slotKey: "child-0", dateOfBirth: "2018-06-02" })], // turns 8 the day after check-in → 7 at check-in
  }));
  assert.equal(r.ok, true);
  if (r.ok) assert.deepEqual(r.built.childAges, [7]);
});

test("a missing child age blocks and names the exact slot(s)", () => {
  const r = buildReservationPricingInput(intent({
    children: 2,
    occupants: [occ({ slotKey: "child-0", ageAtCheckin: 5 })], // child-1 has no age
  }));
  assert.equal(r.ok, false);
  if (!r.ok) {
    assert.equal(r.code, "child_age_missing");
    assert.deepEqual(r.detail.missingChildSlots, ["child-1"]);
    assert.equal(r.detail.missingChildAges, 1);
  }
});

test("children count with zero occupant ages blocks every declared child slot", () => {
  const r = buildReservationPricingInput(intent({ children: 2, occupants: [] }));
  assert.equal(r.ok, false);
  if (!r.ok) assert.deepEqual(r.detail.missingChildSlots, ["child-0", "child-1"]);
});

test("a configured fallback child age fills otherwise-missing slots (never invented by default)", () => {
  const missing = buildReservationPricingInput(intent({ children: 1, occupants: [] }));
  assert.equal(missing.ok, false, "no fallback → blocked");
  const withFallback = buildReservationPricingInput(intent({ children: 1, occupants: [], fallbackChildAge: 6 }));
  assert.equal(withFallback.ok, true);
  if (withFallback.ok) assert.deepEqual(withFallback.built.childAges, [6]);
});

test("a missing room type is rejected before pricing", () => {
  const r = buildReservationPricingInput(intent({ roomTypeId: null }));
  assert.equal(r.ok, false);
  if (!r.ok) assert.equal(r.code, "room_type_required");
});

test("explicit contract and price code are threaded as authoritative selections", () => {
  const r = buildReservationPricingInput(intent({
    agencyId: "ag-1",
    contractId: "ct-1",
    ratePlanId: "rp-1",
    marketId: "mk-1",
    nationality: "DE",
  }));
  assert.equal(r.ok, true);
  if (r.ok) {
    assert.equal(r.built.input.explicitContractId, "ct-1");
    assert.equal(r.built.input.explicitRatePlanId, "rp-1");
    assert.equal(r.built.input.agencyId, "ag-1");
    assert.equal(r.built.input.marketId, "mk-1");
    assert.equal(r.built.input.nationality, "DE");
  }
});

test("an explicit occupant age beats the DOB when both are present", () => {
  const r = buildReservationPricingInput(intent({
    children: 1,
    occupants: [occ({ slotKey: "child-0", ageAtCheckin: 3, dateOfBirth: "2010-01-01" })],
  }));
  assert.equal(r.ok, true);
  if (r.ok) assert.deepEqual(r.built.childAges, [3]);
});
