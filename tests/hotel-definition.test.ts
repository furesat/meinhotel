import test from "node:test";
import assert from "node:assert/strict";
import { getHotelDefinitionStrings, getSetup03Strings } from "../lib/hotel-definition-i18n";
import { SETUP03_CATALOG, SETUP03_GROUPS, setup03Schemas } from "../lib/validations/hotel-definition-fields";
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
      assert.ok((value as string).trim().length > 0, `${lang} → empty label at ${path}`);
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

// ---- Setup 03 (Varsayılan Otel Ayarları 2) --------------------------------

test("Setup 03 DE/EN/TR dictionaries share the exact same key shape", () => {
  const de = keyPaths(getSetup03Strings("de")).sort();
  const en = keyPaths(getSetup03Strings("en")).sort();
  const tr = keyPaths(getSetup03Strings("tr")).sort();
  assert.deepEqual(en, de, "EN keys diverge from DE");
  assert.deepEqual(tr, de, "TR keys diverge from DE");
});

test("every Setup 03 catalog field has a DE/EN/TR label", () => {
  const fieldKeys = SETUP03_CATALOG.flatMap((g) => g.fields.map((f) => f.key));
  assert.equal(new Set(fieldKeys).size, fieldKeys.length, "duplicate field key in catalog");
  for (const lang of ["de", "en", "tr"] as const) {
    const s = getSetup03Strings(lang);
    for (const key of fieldKeys) {
      const label = (s.labels as Record<string, string>)[key];
      assert.ok(label && label.trim().length > 0, `${lang} missing label for ${key}`);
    }
  }
});

test("every Setup 03 group has a title and a schema", () => {
  for (const g of SETUP03_CATALOG) {
    for (const lang of ["de", "en", "tr"] as const) {
      const title = (getSetup03Strings(lang).groups as Record<string, string>)[g.key];
      assert.ok(title && title.trim().length > 0, `${lang} missing group title for ${g.key}`);
    }
    assert.ok(setup03Schemas[g.key], `missing schema for ${g.key}`);
  }
  assert.deepEqual([...SETUP03_GROUPS].sort(), Object.keys(setup03Schemas).sort());
});

test("every Setup 03 select option is translated", () => {
  for (const g of SETUP03_CATALOG) {
    for (const f of g.fields) {
      if (f.type !== "select" || !f.options) continue;
      for (const value of f.options) {
        for (const lang of ["de", "en", "tr"] as const) {
          const label = (getSetup03Strings(lang).opts as Record<string, string>)[value];
          assert.ok(label && label.trim().length > 0, `${lang} missing opt label for ${value} (field ${f.key})`);
        }
      }
    }
  }
});

test("catalog-built schema coerces toggles, refs and selects", () => {
  const schema = setup03Schemas.reservationOther;
  // empty form → toggles false, everything else null
  const empty = schema.safeParse({});
  assert.ok(empty.success);
  const emptyData = empty.data as Record<string, unknown>;
  assert.equal(emptyData.resCatchDuplicate, false);
  assert.equal(emptyData.resFolioCashUpperLimit, null);
  // checked toggle + valid enum + bad room status enum rejected
  const good = schema.safeParse({ resCatchDuplicate: "on", resRoomStatusAfterCancel: "dirty", resFolioCashUpperLimit: "7000" });
  assert.ok(good.success);
  const goodData = good.data as Record<string, unknown>;
  assert.equal(goodData.resCatchDuplicate, true);
  assert.equal(goodData.resFolioCashUpperLimit, 7000);
  assert.equal(schema.safeParse({ resRoomStatusAfterCancel: "purple" }).success, false);
  // reference fields must be uuids or empty
  const dep = setup03Schemas.departments2.safeParse({ d2CompDept: "not-a-uuid" });
  assert.equal(dep.success, false);
});

test("theme JSON must be valid when provided", () => {
  assert.equal(themeDefaultsSchema.safeParse({ primaryColor: "#9352f4", accentColor: "#a6bef7", warnColor: "#f4a4a4", themeJson: "{not json}" }).success, false);
  const ok = themeDefaultsSchema.safeParse({ primaryColor: "#9352f4", accentColor: "#a6bef7", warnColor: "#f4a4a4", themeJson: '{"primary":"#9352f4"}' });
  assert.ok(ok.success);
});
