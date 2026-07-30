import test from "node:test";
import assert from "node:assert/strict";
import {
  reconstructOccupants,
  reconstructOccupantSlots,
  type OccupantContextRow,
} from "../lib/front-office/occupant-reload";

// Reload reconstruction: persisted reservation_occupants rows rebuild into the
// ordered Adult 1 (primary) / Adult 2 / Adult 3 / Child 1 / Child 2 list with the
// right guests, roles, kinds, order and stay context — including unnamed slots.

function row(over: Partial<OccupantContextRow> & { slot_key: string }): OccupantContextRow {
  return {
    guest_id: null,
    role: "accompanying",
    kind: "adult",
    ordinal: 0,
    age_at_checkin: null,
    nationality: null,
    date_of_birth: null,
    ...over,
  };
}

test("reconstructs primary/Adult2/Adult3/Child1/Child2 in order regardless of row order", () => {
  // Deliberately shuffled input.
  const rows: OccupantContextRow[] = [
    row({ guest_id: "c1", slot_key: "child-0", kind: "child", ordinal: 0, age_at_checkin: 6, date_of_birth: "2020-01-01", nationality: "TR" }),
    row({ guest_id: "a2", slot_key: "adult-2", ordinal: 2, nationality: "DE" }),
    row({ guest_id: "p", slot_key: "adult-0", role: "primary", ordinal: 0, nationality: "TR" }),
    row({ guest_id: "c2", slot_key: "child-1", kind: "child", ordinal: 1, age_at_checkin: 10 }),
    row({ guest_id: "a1", slot_key: "adult-1", ordinal: 1, nationality: "AT" }),
  ];
  const out = reconstructOccupants(rows);
  assert.deepEqual(
    out.map((o) => `${o.role}:${o.kind}:${o.slotKey}:${o.guestId}:A${o.humanIndex}`),
    [
      "primary:adult:adult-0:p:A1",
      "accompanying:adult:adult-1:a1:A2",
      "accompanying:adult:adult-2:a2:A3",
      "accompanying:child:child-0:c1:A1",
      "accompanying:child:child-1:c2:A2",
    ],
  );
});

test("child stay context (age + DOB + nationality) is carried, never fabricated", () => {
  const out = reconstructOccupants([
    row({ guest_id: "p", slot_key: "adult-0", role: "primary" }),
    row({ guest_id: "c", slot_key: "child-0", kind: "child", ordinal: 0, age_at_checkin: 8, date_of_birth: "2018-04-12", nationality: "TR" }),
    row({ guest_id: "c2", slot_key: "child-1", kind: "child", ordinal: 1 }), // age unknown → stays null
  ]);
  const child0 = out.find((o) => o.slotKey === "child-0")!;
  assert.equal(child0.ageAtCheckin, 8);
  assert.equal(child0.dateOfBirth, "2018-04-12");
  assert.equal(child0.nationality, "TR");
  const child1 = out.find((o) => o.slotKey === "child-1")!;
  assert.equal(child1.ageAtCheckin, null, "an unknown child age is never invented");
});

test("exactly one primary, and it is Adult 1", () => {
  const out = reconstructOccupants([
    row({ guest_id: "a1", slot_key: "adult-1", ordinal: 1 }),
    row({ guest_id: "p", slot_key: "adult-0", role: "primary" }),
  ]);
  const primaries = out.filter((o) => o.role === "primary");
  assert.equal(primaries.length, 1);
  assert.equal(primaries[0].humanIndex, 1, "the primary is Adult 1");
  assert.equal(out[0].role, "primary", "the primary sorts first");
});

test("an UNNAMED slot reloads as a real slot with a null guest id", () => {
  const out = reconstructOccupants([
    row({ guest_id: "p", slot_key: "adult-0", role: "primary" }),
    row({ guest_id: null, slot_key: "adult-1", ordinal: 1 }),
    row({ guest_id: null, slot_key: "child-0", kind: "child", ordinal: 0, age_at_checkin: 7 }),
  ]);
  const a2 = out.find((o) => o.slotKey === "adult-1")!;
  assert.equal(a2.guestId, null, "unnamed Adult 2 has no guest");
  assert.equal(a2.humanIndex, 2);
  const c1 = out.find((o) => o.slotKey === "child-0")!;
  assert.equal(c1.guestId, null, "unnamed Child 1 has no guest");
  assert.equal(c1.ageAtCheckin, 7, "its stay age is still carried");
});

test("reconstructOccupantSlots derives the exact set from counts + rows (legacy gaps become unnamed)", () => {
  // A pre-hardening reservation with only the primary persisted; adults=3, children=1.
  const out = reconstructOccupantSlots(
    [row({ guest_id: "p", slot_key: "adult-0", role: "primary", nationality: "TR" })],
    3,
    1,
  );
  assert.deepEqual(
    out.map((o) => `${o.role}:${o.slotKey}:${o.guestId ?? "∅"}:A${o.humanIndex}`),
    [
      "primary:adult-0:p:A1",
      "accompanying:adult-1:∅:A2",
      "accompanying:adult-2:∅:A3",
      "accompanying:child-0:∅:A1",
    ],
  );
  // A persisted unnamed slot's context is overlaid onto the derived skeleton.
  const withUnnamed = reconstructOccupantSlots(
    [
      row({ guest_id: "p", slot_key: "adult-0", role: "primary" }),
      row({ guest_id: null, slot_key: "child-0", kind: "child", ordinal: 0, age_at_checkin: 6, nationality: "DE" }),
    ],
    1,
    1,
  );
  const child = withUnnamed.find((o) => o.slotKey === "child-0")!;
  assert.equal(child.ageAtCheckin, 6);
  assert.equal(child.nationality, "DE");
});
