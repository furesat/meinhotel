import test from "node:test";
import assert from "node:assert/strict";
import { reconstructOccupants, type OccupantContextRow } from "../lib/front-office/occupant-reload";

// Reload reconstruction: persisted reservation_occupants rows rebuild into the
// ordered Adult 1 (primary) / Adult 2 / Adult 3 / Child 1 / Child 2 list with the
// right guests, roles, kinds, order and stay context.

function row(over: Partial<OccupantContextRow> & { guest_id: string | null; slot_key: string }): OccupantContextRow {
  return {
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

test("reload preserves unnamed Adult 2 and Child 1 slots with nullable guest ids", () => {
  const out = reconstructOccupants([
    row({ guest_id: "p", slot_key: "adult-0", role: "primary" }),
    row({ guest_id: null, slot_key: "adult-1", ordinal: 1, nationality: "DE" }),
    row({
      guest_id: null,
      slot_key: "child-0",
      kind: "child",
      ordinal: 0,
      nationality: "TR",
      date_of_birth: "2018-04-12",
      age_at_checkin: 8,
    }),
  ]);

  assert.deepEqual(
    out.map(({ slotKey, guestId }) => ({ slotKey, guestId })),
    [
      { slotKey: "adult-0", guestId: "p" },
      { slotKey: "adult-1", guestId: null },
      { slotKey: "child-0", guestId: null },
    ],
  );
  assert.equal(out[1].nationality, "DE");
  assert.equal(out[2].nationality, "TR");
  assert.equal(out[2].dateOfBirth, "2018-04-12");
  assert.equal(out[2].ageAtCheckin, 8);
});
