import test from "node:test";
import assert from "node:assert/strict";
import {
  marketSchema,
  segmentGroupSchema,
  segmentSchema,
  sourceCodeSchema,
  reasonSchema,
  cancellationRuleSchema,
} from "../lib/validations/settings";
import { SETUP03_CATALOG, setup03Schemas } from "../lib/validations/hotel-definition-fields";
import { getSetup03Strings } from "../lib/hotel-definition-i18n";

const HOTEL = "11111111-1111-4111-8111-111111111111";
const GROUP = "22222222-2222-4222-8222-222222222222";

test("market and segment group require code/name", () => {
  assert.ok(marketSchema.safeParse({ hotel_id: HOTEL, code: "tr", name: "Türkei", is_active: "on" }).success);
  assert.equal(marketSchema.safeParse({ hotel_id: HOTEL, code: "", name: "x" }).success, false);
  assert.ok(segmentGroupSchema.safeParse({ hotel_id: HOTEL, name: "Leisure" }).success);
  assert.equal(segmentGroupSchema.safeParse({ hotel_id: HOTEL, name: "" }).success, false);
});

test("segment links a group by uuid and uppercases its code", () => {
  const ok = segmentSchema.safeParse({ hotel_id: HOTEL, code: "corp", name: "Corporate", segment_group_id: GROUP });
  assert.ok(ok.success);
  assert.equal(ok.data.code, "CORP");
  assert.equal(ok.data.segment_group_id, GROUP);
  assert.equal(segmentSchema.safeParse({ hotel_id: HOTEL, code: "x", name: "x", segment_group_id: "nope" }).success, false);
  // empty group is allowed → null
  assert.equal(segmentSchema.safeParse({ hotel_id: HOTEL, code: "x", name: "x", segment_group_id: "" }).data?.segment_group_id, null);
});

test("source category and reason type are constrained enums", () => {
  assert.ok(sourceCodeSchema.safeParse({ hotel_id: HOTEL, code: "web", name: "Website", category: "direct" }).success);
  assert.equal(sourceCodeSchema.safeParse({ hotel_id: HOTEL, code: "web", name: "Website", category: "invalid" }).success, false);
  assert.ok(reasonSchema.safeParse({ hotel_id: HOTEL, code: "up1", name: "Guest request", reason_type: "upgrade" }).success);
  assert.equal(reasonSchema.safeParse({ hotel_id: HOTEL, code: "x", name: "x", reason_type: "banana" }).success, false);
});

test("cancellation rule coerces numbers, keeps decimals, bounds penalty type", () => {
  const ok = cancellationRuleSchema.safeParse({ hotel_id: HOTEL, code: "flex", name: "Flexible", days_before_arrival: "3", penalty_type: "percentage", penalty_value: "12.5", option_days: "", description: "" });
  assert.ok(ok.success, ok.success ? "" : JSON.stringify(ok.error.issues));
  assert.equal(ok.data.days_before_arrival, 3);
  assert.equal(ok.data.penalty_value, 12.5);
  assert.equal(ok.data.option_days, null);
  assert.equal(ok.data.description, null);
  assert.equal(cancellationRuleSchema.safeParse({ hotel_id: HOTEL, code: "x", name: "x", penalty_type: "wat" }).success, false);
});

test("Setup 03 reservation defaults reference market/segment/source, not free text", () => {
  const defaults = SETUP03_CATALOG.find((g) => g.key === "reservationDefaults");
  assert.ok(defaults);
  const byKey = Object.fromEntries(defaults!.fields.map((f) => [f.key, f.type]));
  assert.equal(byKey.resDefMarket, "market");
  assert.equal(byKey.resDefSegment, "segment");
  assert.equal(byKey.resDefSource, "source");
  // and they validate as uuid references (empty → null, bad uuid → reject)
  const schema = setup03Schemas.reservationDefaults;
  const parsed = schema.safeParse({ resDefMarket: "", resDefSegment: GROUP, resDefSource: "bad" });
  assert.equal(parsed.success, false); // resDefSource "bad" is not a uuid
  const ok = schema.safeParse({ resDefMarket: HOTEL, resDefSegment: GROUP, resDefSource: "" });
  assert.ok(ok.success);
  assert.equal((ok.data as Record<string, unknown>).resDefSource, null);
  // label parity for the new field across all three languages
  for (const lang of ["de", "en", "tr"] as const) {
    const label = (getSetup03Strings(lang).labels as Record<string, string>).resDefMarket;
    assert.ok(label && label.trim().length > 0, `${lang} missing resDefMarket label`);
  }
});
