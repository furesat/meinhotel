import test from "node:test";
import assert from "node:assert/strict";
import {
  MAX_OCCUPANTS,
  buildOccupantsPayload,
  parseOccupantsPayload,
  parseSlotKey,
  legalAccompanyingSlots,
  validateOccupantSlots,
  type OccupantPayloadEntry,
} from "../lib/front-office/occupant-payload";

// The structured occupant payload (#Part 9 + occupant-integrity): STRICT parse +
// EXACT-slot validation replacing the fixed additional_1..4 field names.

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

test("unknown keys are REJECTED, never silently ignored", () => {
  const res = parseOccupantsPayload('[{"slotKey":"adult-1","kind":"adult","role":"primary"}]');
  assert.equal(res.ok, false);
  if (!res.ok) {
    assert.equal(res.error.code, "unknown_field");
    if (res.error.code === "unknown_field") assert.equal(res.error.field, "role");
  }
});

test("bad slot keys, leading zeros, kind mismatch, duplicates are rejected", () => {
  assert.equal(parseOccupantsPayload('[{"slotKey":"guest-9","kind":"adult"}]').ok, false, "unknown prefix");
  assert.equal(parseOccupantsPayload('[{"slotKey":"adult-01","kind":"adult"}]').ok, false, "leading zero index");
  const mismatch = parseOccupantsPayload('[{"slotKey":"adult-1","kind":"child"}]');
  assert.equal(mismatch.ok, false, "kind must match slot prefix");
  if (!mismatch.ok) assert.equal(mismatch.error.code, "kind_mismatch");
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

test("parseSlotKey rejects malformed keys and parses valid ones", () => {
  assert.deepEqual(parseSlotKey("adult-0"), { kind: "adult", index: 0 });
  assert.deepEqual(parseSlotKey("child-2"), { kind: "child", index: 2 });
  assert.equal(parseSlotKey("adult-01"), null, "leading zero");
  assert.equal(parseSlotKey("teen-1"), null, "unknown kind");
  assert.equal(parseSlotKey("adult-"), null, "no index");
});

test("legalAccompanyingSlots derives the EXACT accompanying set (adult-0 is the primary)", () => {
  assert.deepEqual(legalAccompanyingSlots(3, 2), ["adult-1", "adult-2", "child-0", "child-1"]);
  assert.deepEqual(legalAccompanyingSlots(1, 0), [], "primary-only reservation has no accompanying slots");
  assert.deepEqual(legalAccompanyingSlots(2, 0), ["adult-1"]);
});

test("validateOccupantSlots requires the EXACT legal set — extras and gaps rejected", () => {
  const full = [
    entry({ slotKey: "adult-1", kind: "adult" }),
    entry({ slotKey: "adult-2", kind: "adult" }),
    entry({ slotKey: "child-0", kind: "child" }),
    entry({ slotKey: "child-1", kind: "child" }),
  ];
  assert.equal(validateOccupantSlots(full, 3, 2), null, "exact set is valid");

  // adult-0 is the primary — never a legal accompanying slot.
  const primaryLeak = validateOccupantSlots([entry({ slotKey: "adult-0", kind: "adult" })], 2, 0);
  assert.ok(primaryLeak && primaryLeak.code === "slot_invalid" && primaryLeak.slotKey === "adult-0");

  // Out-of-range accompanying slot (adult-3 when only adult-1..2 are legal).
  const extra = validateOccupantSlots([...full, entry({ slotKey: "adult-3", kind: "adult" })], 3, 2);
  assert.ok(extra && extra.code === "slot_invalid" && extra.slotKey === "adult-3");

  // child-2 when only child-0..1 are legal.
  const badChild = validateOccupantSlots([entry({ slotKey: "child-2", kind: "child" })], 1, 2);
  assert.ok(badChild && badChild.code === "slot_invalid" && badChild.slotKey === "child-2");

  // A legal slot missing from the payload is rejected (the set must be complete).
  const missing = validateOccupantSlots([entry({ slotKey: "adult-1", kind: "adult" })], 3, 0);
  assert.ok(missing && missing.code === "slot_missing" && missing.slotKey === "adult-2");
});

test("an UNNAMED occupant (guestId=null) is legal as long as its slot is present", () => {
  const slots = [entry({ slotKey: "adult-1", kind: "adult", guestId: null })];
  assert.equal(validateOccupantSlots(slots, 2, 0), null);
});
