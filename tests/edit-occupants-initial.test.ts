import test from "node:test";
import assert from "node:assert/strict";
import {
  buildEditOccupantsInitial,
  type LoadedOccupantSlot,
  type LoadedReservationForEdit,
} from "../lib/front-office/edit-occupants-initial";

// Pure reconstruction of the edit seed from persisted occupant context: primary
// identity + stay contact, accompanying guests into their STABLE slots, empty
// slots skipped, stay nationality/DOB carried, and the concurrency version.

function slot(over: Partial<LoadedOccupantSlot> = {}): LoadedOccupantSlot {
  return {
    slotKey: "adult-0",
    role: "primary",
    kind: "adult",
    ordinal: 0,
    guest: null,
    nationality: null,
    dateOfBirth: null,
    phone: null,
    email: null,
    ...over,
  };
}

function guest(id: string, first: string) {
  return {
    id,
    hotel_id: "hotel-a",
    first_name: first,
    last_name: "X",
    company_name: null,
    email: null,
    phone: null,
    city: null,
    nationality: null,
    date_of_birth: null,
  };
}

function reservation(occupants: LoadedOccupantSlot[], over: Partial<LoadedReservationForEdit> = {}): LoadedReservationForEdit {
  return {
    id: "res-1",
    roomId: "room-1",
    roomNumber: "101",
    checkIn: "2026-07-01",
    checkOut: "2026-07-04",
    adults: 2,
    children: 1,
    updatedAt: "2026-07-01T09:00:00.000Z",
    occupants,
    ...over,
  };
}

test("primary identity, stay contact and the concurrency version are reconstructed", () => {
  const initial = buildEditOccupantsInitial(
    reservation([
      slot({ role: "primary", slotKey: "adult-0", guest: guest("g-primary", "Ana"), nationality: "AT", phone: "+43 1", email: "ana@x.at" }),
    ]),
    "hotel-a",
  );
  assert.equal(initial.primaryGuest?.id, "g-primary");
  assert.equal(initial.primaryNationality, "AT");
  assert.equal(initial.primaryPhone, "+43 1");
  assert.equal(initial.primaryEmail, "ana@x.at");
  assert.equal(initial.updatedAt, "2026-07-01T09:00:00.000Z");
  assert.equal(initial.roomNumber, "101");
  assert.equal(initial.adults, 2);
  assert.equal(initial.children, 1);
});

test("accompanying guests load into their stable slots with stay nationality/DOB", () => {
  const initial = buildEditOccupantsInitial(
    reservation([
      slot({ role: "primary", slotKey: "adult-0", guest: guest("g-primary", "Ana") }),
      slot({ role: "accompanying", slotKey: "adult-1", ordinal: 1, guest: guest("g-2", "Ben"), nationality: "DE" }),
      slot({ role: "accompanying", slotKey: "child-0", kind: "child", ordinal: 0, guest: guest("g-3", "Cem"), nationality: "TR", dateOfBirth: "2018-04-12" }),
    ]),
    "hotel-a",
  );
  assert.equal(initial.accompanying["adult-1"]?.guest?.id, "g-2");
  assert.equal(initial.accompanying["adult-1"]?.nationality, "DE");
  assert.equal(initial.accompanying["child-0"]?.guest?.id, "g-3");
  assert.equal(initial.accompanying["child-0"]?.dateOfBirth, "2018-04-12");
});

test("a truly empty accompanying slot is omitted; a data-only (unnamed) slot is kept", () => {
  const initial = buildEditOccupantsInitial(
    reservation([
      slot({ role: "primary", slotKey: "adult-0", guest: guest("g-primary", "Ana") }),
      slot({ role: "accompanying", slotKey: "adult-1", ordinal: 1, guest: null }), // empty → omitted
      slot({ role: "accompanying", slotKey: "adult-2", ordinal: 2, guest: null, nationality: "IT" }), // data-only → kept
    ]),
    "hotel-a",
  );
  assert.equal(initial.accompanying["adult-1"], undefined, "the empty slot is left to the occupancy skeleton");
  assert.ok(initial.accompanying["adult-2"], "the unnamed data-carrying slot is seeded");
  assert.equal(initial.accompanying["adult-2"]?.guest, null);
  assert.equal(initial.accompanying["adult-2"]?.nationality, "IT");
});

test("a missing primary guest yields a null primaryGuest (never fabricated)", () => {
  const initial = buildEditOccupantsInitial(
    reservation([slot({ role: "primary", slotKey: "adult-0", guest: null })]),
    "hotel-a",
  );
  assert.equal(initial.primaryGuest, null);
});
