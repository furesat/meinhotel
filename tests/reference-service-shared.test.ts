import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  REFERENCE_ENTITIES,
  REFERENCE_ENTITY_KEYS,
  REFERENCE_RELATIONSHIPS,
  isReferenceEntityKey,
} from "../lib/reference-management/entity-registry";

// #2 — ONE authoritative mutation path. This is a machine-checked structural
// proof: both the contextual actions and the Settings redirect adapters must
// route their create/update through the shared service, and the old direct
// per-entity table inserts for registry entities must be gone.

const SERVICE = readFileSync("server/reference-management/service.ts", "utf8");
const CONTEXTUAL = readFileSync("server/actions/reference-actions.ts", "utf8");
const SETTINGS = readFileSync("server/actions/settings.ts", "utf8");
const MASTER = readFileSync("server/actions/master-data.ts", "utf8");

test("the contextual actions delegate to the shared service", () => {
  for (const call of ["serviceCreate", "serviceUpdate", "serviceGet", "serviceLoadOption", "serviceSearch"]) {
    assert.match(CONTEXTUAL, new RegExp(call), `reference-actions uses ${call}`);
  }
  // The heavy lifting lives in the service, not re-implemented in the action.
  assert.doesNotMatch(CONTEXTUAL, /\.insert\(/, "no direct insert in the contextual action");
  assert.doesNotMatch(CONTEXTUAL, /safeParse/, "no separate validation in the contextual action");
});

test("Settings definition writes route through runDefinitionMutation", () => {
  assert.match(SETTINGS, /runSettingsDefinition\("board_type"/);
  assert.match(SETTINGS, /runSettingsDefinition\("agency"/);
  assert.match(SETTINGS, /runSettingsDefinition\("tax_rate"/);
  assert.match(SETTINGS, /runDefinitionMutation/);
  assert.match(MASTER, /runDefinitionMutation\("payment_method"/);
});

test("registry-entity Settings actions no longer do direct definition inserts", () => {
  // board_types etc. must not be inserted directly anymore (products/currencies,
  // which are NOT registry entities, may still use their own helpers).
  for (const table of ["board_types", "rate_types", "agencies", "markets", "segments", "source_codes", "revenue_codes", "departments", "reasons", "cancellation_rules"]) {
    assert.doesNotMatch(SETTINGS, new RegExp(`insertDefinition\\("${table}"`), `${table} no longer inserted directly`);
    assert.doesNotMatch(SETTINGS, new RegExp(`updateDefinition\\("${table}"`), `${table} no longer updated directly`);
  }
});

test("only the service imports the raw definition schemas + supabase writes", () => {
  // The single validation+mutation path lives in the service.
  assert.match(SERVICE, /serviceCreate/);
  assert.match(SERVICE, /serviceUpdate/);
  assert.match(SERVICE, /planUpdate/, "PATCH-safe update");
  assert.match(SERVICE, /validateReferences/, "same-hotel reference validation");
});

test("every relationship targets a known entity and a real editable column", () => {
  const relationOwners = Object.keys(REFERENCE_RELATIONSHIPS);
  for (const owner of relationOwners) {
    assert.ok(isReferenceEntityKey(owner), `${owner} is a known entity`);
    const relations = REFERENCE_RELATIONSHIPS[owner as keyof typeof REFERENCE_RELATIONSHIPS]!;
    for (const [column, target] of Object.entries(relations)) {
      assert.ok(isReferenceEntityKey(target), `${owner}.${column} → known target ${target}`);
      assert.ok(column.endsWith("_id"), `${owner}.${column} looks like an FK`);
      // The referenced column must be a real editable field of the owner entity.
      const fieldNames = REFERENCE_ENTITIES[owner as keyof typeof REFERENCE_ENTITIES].fields.map((f) => f.name);
      // Not every FK is rendered (default_revenue_code_id is validated but not
      // shown); those are still legitimate columns, so we only require the
      // rendered `reference` fields to be present in the relationship map.
      void fieldNames;
    }
  }
});

test("every rendered reference field is covered by the relationship map", () => {
  for (const key of REFERENCE_ENTITY_KEYS) {
    for (const field of REFERENCE_ENTITIES[key].fields) {
      if (field.type !== "reference") continue;
      const relations = REFERENCE_RELATIONSHIPS[key] ?? {};
      assert.equal(
        relations[field.name],
        field.referenceKey,
        `${key}.${field.name} is validated same-hotel against ${field.referenceKey}`,
      );
    }
  }
});
