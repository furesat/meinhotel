import test from "node:test";
import assert from "node:assert/strict";
import { getSettingsStrings } from "../lib/settings-i18n";

function keyPaths(obj: unknown, prefix = ""): string[] {
  if (obj === null || typeof obj !== "object") return [prefix];
  return Object.entries(obj as Record<string, unknown>).flatMap(([k, v]) =>
    keyPaths(v, prefix ? `${prefix}.${k}` : k),
  );
}

test("settings dictionaries have identical DE/EN/TR key shape", () => {
  const de = keyPaths(getSettingsStrings("de")).sort();
  const en = keyPaths(getSettingsStrings("en")).sort();
  const tr = keyPaths(getSettingsStrings("tr")).sort();
  assert.deepEqual(en, de, "EN keys diverge from DE");
  assert.deepEqual(tr, de, "TR keys diverge from DE");
});

test("English settings labels are present and not falling back to German", () => {
  const en = getSettingsStrings("en");
  // New Setup 04/05/06 + classification keys the reviewer flagged.
  assert.equal(en.sections.departmentGroups, "Department groups");
  assert.equal(en.sections.segmentGroups, "Segment groups");
  assert.equal(en.sections.cancellationRules, "Cancellation & option rules");
  assert.equal(en.fields.accountCode, "Account code");
  assert.equal(en.fields.penaltyType, "Penalty type");
  assert.equal(en.enums.reasonTypes.late_checkout, "Late check-out");
  for (const path of keyPaths(en)) {
    const value = path.split(".").reduce<unknown>((acc, k) => (acc as Record<string, unknown> | undefined)?.[k], en as unknown);
    assert.equal(typeof value, "string");
    assert.ok((value as string).trim().length > 0, `empty EN label at ${path}`);
  }
});
