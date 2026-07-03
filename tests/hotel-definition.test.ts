import test from "node:test";
import assert from "node:assert/strict";
import { getHotelDefinitionStrings } from "../lib/hotel-definition-i18n";
import {
  hotelDefinitionSchemas,
  HOTEL_DEFINITION_GROUPS,
  hotelProfileSchema,
  generalDefaultsSchema,
  onlineReservationDefaultsSchema,
  themeDefaultsSchema,
} from "../lib/validations/hotel-definition";

// Recursively collect dotted key paths so DE/EN/TR can be compared structurally.
function keyPaths(obj: unknown, prefix = ""): string[] {
  if (obj === null || typeof obj !== "object") return [prefix];
  return Object.entries(obj as Record<string, unknown>).flatMap(([k, v]) =>
    keyPaths(v, prefix ? `${prefix}.${k}` : k),
  );
}

test("DE/EN/TR hotel-definition dictionaries share the exact same key shape", () => {
  const de = keyPaths(getHotelDefinitionStrings("de")).sort();
  const en = keyPaths(getHotelDefinitionStrings("en")).sort();
  const tr = keyPaths(getHotelDefinitionStrings("tr")).sort();
  assert.deepEqual(en, de, "EN keys diverge from DE");
  assert.deepEqual(tr, de, "TR keys diverge from DE");
});

test("no translation leaves a label empty", () => {
  for (const lang of ["de", "en", "tr"] as const) {
    for (const path of keyPaths(getHotelDefinitionStrings(lang))) {
      const value = path.split(".").reduce<unknown>((acc, k) => (acc as Record<string, unknown> | undefined)?.[k], getHotelDefinitionStrings(lang) as unknown);
      assert.equal(typeof value, "string");
      assert.ok(value.trim().length > 0, `${lang} → empty label at ${path}`);
    }
  }
});

test("every settings group has a schema and appears in the group list", () => {
  const keys = Object.keys(hotelDefinitionSchemas).sort();
  assert.deepEqual([...HOTEL_DEFINITION_GROUPS].sort(), keys);
  assert.equal(keys.length, 10);
});

test("profile schema coerces numbers, nulls empty text, and rejects bad currency", () => {
  const ok = hotelProfileSchema.safeParse({
    starRating: "5",
    roomCapacity: "50",
    bedCapacity: "110",
    ownershipType: "hotel",
    folioCurrency: "try",
    conceptName: "",
    latitude: "39.15",
    longitude: "20.22",
  });
  assert.ok(ok.success, ok.success ? "" : JSON.stringify(ok.error.issues));
  assert.equal(ok.data.starRating, 5);
  assert.equal(ok.data.roomCapacity, 50);
  assert.equal(ok.data.folioCurrency, "TRY");
  assert.equal(ok.data.conceptName, null);
  assert.equal(ok.data.latitude, 39.15);

  assert.equal(hotelProfileSchema.safeParse({ ownershipType: "hotel", folioCurrency: "EURO" }).success, false);
  assert.equal(hotelProfileSchema.safeParse({ ownershipType: "spaceship" }).success, false);
});

test("empty numeric fields become null rather than 0", () => {
  const parsed = onlineReservationDefaultsSchema.safeParse({});
  assert.ok(parsed.success);
  assert.equal(parsed.data.maxAdults, null);
  assert.equal(parsed.data.minStay, null);
  // absent checkboxes default to false
  assert.equal(parsed.data.askBirthDate, false);
});

test("general defaults require a known language enum", () => {
  assert.equal(generalDefaultsSchema.safeParse({ defaultLanguage: "fr", boardSplitMethod: "passive", doorCardType: "none" }).success, false);
  const ok = generalDefaultsSchema.safeParse({ defaultLanguage: "de", boardSplitMethod: "active", doorCardType: "salto", posDayEndHour: "5" });
  assert.ok(ok.success);
  assert.equal(ok.data.posDayEndHour, 5);
});

test("theme JSON must be valid when provided", () => {
  assert.equal(themeDefaultsSchema.safeParse({ primaryColor: "#9352f4", accentColor: "#a6bef7", warnColor: "#f4a4a4", themeJson: "{not json}" }).success, false);
  const ok = themeDefaultsSchema.safeParse({ primaryColor: "#9352f4", accentColor: "#a6bef7", warnColor: "#f4a4a4", themeJson: '{"primary":"#9352f4"}' });
  assert.ok(ok.success);
});
