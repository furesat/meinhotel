import test from "node:test";
import assert from "node:assert/strict";
import { languages } from "../lib/i18n";
import {
  occupantSlotLabel,
  occupantErrorMessage,
  occupantParseErrorToCode,
  occupantSlotErrorToCode,
  type OccupantErrorCode,
} from "../lib/front-office/occupant-errors";

// Typed occupant errors must localize safely — a human-facing slot label, never a
// raw UUID / SQL / PostgREST / table name.

const CODES: OccupantErrorCode[] = [
  "occupant_guest_not_found",
  "occupant_cross_hotel",
  "occupant_duplicate",
  "primary_as_additional",
  "occupant_count_mismatch",
  "occupant_slot_invalid",
  "occupant_slot_missing",
  "occupant_unknown_field",
  "occupant_name_required",
  "child_age_missing",
  "occupant_context_invalid",
];

test("slot labels are human-facing (Adult 2 / Child 1), never the raw key", () => {
  assert.equal(occupantSlotLabel("adult-1", "en"), "Adult 2");
  assert.equal(occupantSlotLabel("child-0", "en"), "Child 1");
  assert.equal(occupantSlotLabel("adult-2", "tr"), "Yetişkin 3");
  assert.equal(occupantSlotLabel("child-1", "de"), "Kind 2");
  // A malformed / missing key never leaks — falls back to a generic heading.
  assert.ok(occupantSlotLabel("nope-9", "en").length > 0);
  assert.ok(!occupantSlotLabel("nope-9", "en").includes("nope-9"));
});

test("every occupant error resolves to a non-empty, leak-free message in all languages", () => {
  const uuid = "11111111-1111-4111-8111-111111111111";
  for (const lang of languages) {
    for (const code of CODES) {
      const message = occupantErrorMessage(code, lang, "adult-1");
      assert.ok(message.trim().length > 0, `${lang}:${code} non-empty`);
      assert.ok(!message.includes("{slot}"), `${lang}:${code} slot placeholder filled`);
      assert.ok(!message.includes(uuid), `${lang}:${code} no uuid`);
      assert.ok(!/PT\d{3}|PGRST|select |insert |reservation_occupants|stay_guests/i.test(message), `${lang}:${code} no sql/table leak`);
    }
    // Slot-scoped codes actually inject the label.
    assert.ok(occupantErrorMessage("primary_as_additional", lang, "adult-1").includes(occupantSlotLabel("adult-1", lang)));
  }
});

test("parse + slot errors map to typed occupant codes with the offending slot", () => {
  assert.deepEqual(occupantParseErrorToCode({ code: "unknown_field", slotKey: "adult-1", field: "role" }), {
    code: "occupant_unknown_field",
    slotKey: "adult-1",
  });
  assert.deepEqual(occupantParseErrorToCode({ code: "duplicate_guest", slotKey: "child-0" }), {
    code: "occupant_duplicate",
    slotKey: "child-0",
  });
  assert.deepEqual(occupantParseErrorToCode({ code: "invalid_json" }), { code: "occupant_context_invalid" });
  assert.deepEqual(occupantSlotErrorToCode({ code: "slot_invalid", slotKey: "adult-9" }), {
    code: "occupant_slot_invalid",
    slotKey: "adult-9",
  });
  assert.deepEqual(occupantSlotErrorToCode({ code: "slot_missing", slotKey: "child-1" }), {
    code: "occupant_slot_missing",
    slotKey: "child-1",
  });
});
