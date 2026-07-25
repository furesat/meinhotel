import test from "node:test";
import assert from "node:assert/strict";
import {
  MANAGE_POLICIES,
  REFERENCE_ENTITIES,
  REFERENCE_ENTITY_KEYS,
  canManage,
  fullCardRouteFor,
  isReferenceEntityKey,
  referenceEntity,
} from "../lib/reference-management/entity-registry";

// The registry is the closed contract: the browser only ever names a key from
// here, and the server dispatch is exhaustive over it. These tests pin the
// classification (which entities are managed, who may manage them) and the
// internal consistency the editor UI relies on.

test("only known keys are accepted; arbitrary strings are rejected", () => {
  assert.equal(isReferenceEntityKey("board_type"), true);
  assert.equal(isReferenceEntityKey("agency"), true);
  // A client trying to smuggle a table/action name must fail the gate.
  assert.equal(isReferenceEntityKey("guests"), false);
  assert.equal(isReferenceEntityKey("reservation_status"), false);
  assert.equal(isReferenceEntityKey("hotels; drop table"), false);
  assert.equal(isReferenceEntityKey(""), false);
  assert.equal(isReferenceEntityKey(null), false);
});

test("every entity has a management policy and supports create+edit", () => {
  for (const key of REFERENCE_ENTITY_KEYS) {
    assert.ok(MANAGE_POLICIES[key], `${key} has a manage policy`);
    const descriptor = REFERENCE_ENTITIES[key];
    assert.equal(descriptor.key, key);
    assert.ok(descriptor.table.length > 0, `${key} maps to a table`);
    assert.equal(descriptor.supportsCreate, true);
    assert.equal(descriptor.supportsEdit, true);
  }
});

test("agency management uses the canonical agency.manage permission", () => {
  const policy = MANAGE_POLICIES.agency;
  assert.equal(policy.kind, "permission");
  // owner/manager hold agency.manage; front_office does not.
  assert.equal(canManage(policy, "owner"), true);
  assert.equal(canManage(policy, "manager"), true);
  assert.equal(canManage(policy, "front_office"), false);
  assert.equal(canManage(policy, "accounting"), false);
});

test("definitions are owner/manager only; unresolved role fails closed", () => {
  const policy = MANAGE_POLICIES.board_type;
  assert.equal(canManage(policy, "owner"), true);
  assert.equal(canManage(policy, "manager"), true);
  assert.equal(canManage(policy, "front_office"), false);
  assert.equal(canManage(policy, "housekeeping"), false);
  // Fail-closed: an empty/unknown role never manages anything.
  assert.equal(canManage(policy, ""), false);
  assert.equal(canManage(policy, "root"), false);
});

test("only complex entities expose a full-card route", () => {
  assert.equal(typeof fullCardRouteFor("agency", "abc"), "string");
  assert.ok(fullCardRouteFor("agency", "abc")!.includes("abc"));
  // Simple definitions have no full card.
  assert.equal(fullCardRouteFor("board_type", "abc"), null);
  assert.equal(fullCardRouteFor("market", "abc"), null);
});

test("field descriptors are internally consistent", () => {
  for (const key of REFERENCE_ENTITY_KEYS) {
    const descriptor = referenceEntity(key);
    assert.ok(descriptor.fields.length > 0, `${key} has editor fields`);
    for (const field of descriptor.fields) {
      if (field.type === "select") {
        assert.ok(field.choices && field.choices.length > 0, `${key}.${field.name} select has choices`);
      }
      if (field.type === "reference") {
        assert.ok(field.referenceKey, `${key}.${field.name} reference has a referenceKey`);
        assert.ok(
          isReferenceEntityKey(field.referenceKey!),
          `${key}.${field.name} references a known entity`,
        );
      }
    }
    // Every entity carries an is_active flag (drives deactivate/inactive UX).
    assert.ok(
      descriptor.fields.some((field) => field.name === "is_active"),
      `${key} has an is_active field`,
    );
  }
});

test("segment editor preserves its group relation; source keeps its category", () => {
  const segment = referenceEntity("segment");
  assert.ok(segment.fields.some((f) => f.name === "segment_group_id" && f.type === "reference"));
  const source = referenceEntity("source_code");
  assert.ok(source.fields.some((f) => f.name === "category" && f.type === "select"));
});
