import test from "node:test";
import assert from "node:assert/strict";
import { languages } from "../lib/i18n";
import { referenceStrings, withQuery } from "../lib/reference-management/i18n";
import { REFERENCE_ENTITIES, REFERENCE_ENTITY_KEYS } from "../lib/reference-management/entity-registry";

// Phase 16: every new visible string must exist in Turkish, German and English.
// The dictionary is typed against the German source of truth, but these runtime
// tests prove the key SETS match and that every registry labelKey resolves.

function keyPaths(object: Record<string, unknown>, prefix = ""): string[] {
  const paths: string[] = [];
  for (const [key, value] of Object.entries(object)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (value && typeof value === "object") paths.push(...keyPaths(value as Record<string, unknown>, path));
    else paths.push(path);
  }
  return paths;
}

test("de/tr/en expose identical key sets", () => {
  const de = keyPaths(referenceStrings("de") as unknown as Record<string, unknown>).sort();
  for (const language of languages) {
    const other = keyPaths(referenceStrings(language) as unknown as Record<string, unknown>).sort();
    assert.deepEqual(other, de, `${language} has the same keys as de`);
  }
});

test("no reference string is empty in any language", () => {
  for (const language of languages) {
    const strings = referenceStrings(language);
    for (const path of keyPaths(strings as unknown as Record<string, unknown>)) {
      const value = path
        .split(".")
        .reduce<unknown>((acc, key) => (acc as Record<string, unknown>)[key], strings);
      assert.ok(typeof value === "string" && value.trim().length > 0, `${language}:${path} is non-empty`);
    }
  }
});

test("every registry entity + field + choice labelKey resolves in all languages", () => {
  for (const language of languages) {
    const strings = referenceStrings(language);
    for (const key of REFERENCE_ENTITY_KEYS) {
      const descriptor = REFERENCE_ENTITIES[key];
      assert.ok(
        (strings.entities as Record<string, string>)[descriptor.labelKey],
        `${language}: entity label ${descriptor.labelKey}`,
      );
      for (const field of descriptor.fields) {
        assert.ok(
          (strings.fields as Record<string, string>)[field.labelKey],
          `${language}: field label ${field.labelKey}`,
        );
        for (const choice of field.choices ?? []) {
          assert.ok(
            (strings.choices as Record<string, string>)[choice.labelKey],
            `${language}: choice label ${choice.labelKey}`,
          );
        }
      }
    }
  }
});

test("createQuery interpolates the typed query", () => {
  assert.equal(withQuery(referenceStrings("en").actions.createQuery, "Acme"), "Create “Acme”");
  assert.ok(withQuery(referenceStrings("tr").actions.createQuery, "Acme").includes("Acme"));
  assert.ok(withQuery(referenceStrings("de").actions.createQuery, "Acme").includes("Acme"));
});
