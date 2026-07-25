import test from "node:test";
import assert from "node:assert/strict";
import {
  MAX_OCCUPANTS,
  buildOccupantsPayload,
  parseOccupantsPayload,
  validateOccupantCounts,
  type OccupantPayloadEntry,
} from "../lib/front-office/occupant-payload";

// The structured occupant payload (#Part 9): strict parse + validation replacing
// the fixed additional_1..4 field names.

const entry = (over: Partial<OccupantPayloadEntry> = {}): OccupantPayloadEntry => ({
  slotKey: "adult-1",
  kind: "adult",
  guestId: null,
  firstName: null,
  lastName: null,
  nationality: null,
  dateOfBirth: null,
  ageAtCheckin: null,
  ...over,
});

test("build → parse round-trips a valid payload", () => {
  const payload = buildOccupantsPayload([
    entry({ slotKey: "adult-1", kind: "adult", guestId: "11111111-1111-4111-8111-111111111111", nationality: "AT" }),
    entry({ slotKey: "child-0", kind: "child", firstName: "Kid", dateOfBirth: "2018-04-12", ageAtCheckin: 8, nationality: "TR" }),
  ]);
  const result = parseOccupantsPayload(payload);
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.occupants.length, 2);
    assert.equal(result.occupants[0].guestId, "11111111-1111-4111-8111-111111111111");
    assert.equal(result.occupants[1].dateOfBirth, "2018-04-12");
    assert.equal(result.occupants[1].ageAtCheckin, 8);
  }
});

test("empty / whitespace payload is an empty occupant list", () => {
  for (const raw of ["", "   ", null, undefined]) {
    const result = parseOccupantsPayload(raw);
    assert.equal(result.ok, true);
    if (result.ok) assert.equal(result.occupants.length, 0);
  }
});

test("malformed JSON and non-arrays are rejected with typed errors", () => {
  assert.deepEqual(parseOccupantsPayload("{not json"), { ok: false, error: { code: "invalid_json" } });
  assert.deepEqual(parseOccupantsPayload('{"a":1}'), { ok: false, error: { code: "not_array" } });
});

test("bad slot keys, kind mismatch, duplicates are rejected", () => {
  assert.equal(parseOccupantsPayload('[{"slotKey":"guest-9","kind":"adult"}]').ok, false);
  assert.equal(parseOccupantsPayload('[{"slotKey":"adult-1","kind":"child"}]').ok, false, "kind must match slot prefix");
  const dupSlot = parseOccupantsPayload('[{"slotKey":"adult-1","kind":"adult"},{"slotKey":"adult-1","kind":"adult"}]');
  assert.equal(dupSlot.ok, false);
  if (!dupSlot.ok) assert.equal(dupSlot.error.code, "duplicate_slot");
});

test("bad guest id and duplicate guest across slots are rejected", () => {
  const bad = parseOccupantsPayload('[{"slotKey":"adult-1","kind":"adult","guestId":"not-a-uuid"}]');
  assert.equal(bad.ok, false);
  if (!bad.ok) assert.equal(bad.error.code, "bad_guest_id");
  const g = "11111111-1111-4111-8111-111111111111";
  const dup = parseOccupantsPayload(
    `[{"slotKey":"adult-1","kind":"adult","guestId":"${g}"},{"slotKey":"child-0","kind":"child","guestId":"${g}"}]`,
  );
  assert.equal(dup.ok, false);
  if (!dup.ok) assert.equal(dup.error.code, "duplicate_guest");
});

test("bad DOB and out-of-range age are rejected", () => {
  const dob = parseOccupantsPayload('[{"slotKey":"child-0","kind":"child","dateOfBirth":"12/04/2018"}]');
  assert.equal(dob.ok, false);
  if (!dob.ok) assert.equal(dob.error.code, "bad_dob");
  const age = parseOccupantsPayload('[{"slotKey":"child-0","kind":"child","ageAtCheckin":-3}]');
  assert.equal(age.ok, false);
  if (!age.ok) assert.equal(age.error.code, "bad_age");
});

test("over-length payloads are rejected", () => {
  const many = Array.from({ length: MAX_OCCUPANTS + 1 }, (_, i) => ({ slotKey: `adult-${i + 1}`, kind: "adult" }));
  const result = parseOccupantsPayload(JSON.stringify(many));
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.error.code, "too_many");
});

test("count validation rejects only EXCESS occupants (fewer is legal)", () => {
  const occupants = [entry({ slotKey: "adult-1", kind: "adult" }), entry({ slotKey: "child-0", kind: "child" })];
  assert.equal(validateOccupantCounts(occupants, 2, 1), null, "1 accompanying adult + 1 child within 2 adults + 1 child");
  assert.equal(validateOccupantCounts(occupants, 3, 2), null, "fewer than declared is legal (unnamed occupants)");
  // More accompanying adults than adults-1 → tampering.
  const excess = validateOccupantCounts([entry({ slotKey: "adult-1", kind: "adult" }), entry({ slotKey: "adult-2", kind: "adult" })], 2, 0);
  assert.ok(excess && excess.code === "count_mismatch", "2 accompanying adults exceed 1 allowed");
});
