import test from "node:test";
import assert from "node:assert/strict";
import {
  classifyDriverError,
  failResult,
  isDuplicateError,
  okResult,
} from "../lib/reference-management/result";

// The result contract exists to guarantee the browser never sees raw SQL /
// PostgREST text. These tests pin the classification and the structured shapes.

test("okResult wraps the option", () => {
  const result = okResult({ id: "1", label: "Alpha", active: true });
  assert.equal(result.ok, true);
  if (result.ok) assert.equal(result.option.label, "Alpha");
});

test("failResult carries a safe code + field errors, never raw driver text", () => {
  const result = failResult("validation", "Please check the fields.", {
    fieldErrors: { code: "Code is required." },
  });
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.code, "validation");
    assert.equal(result.fieldErrors?.code, "Code is required.");
  }
});

test("unique violations classify as duplicate", () => {
  assert.equal(classifyDriverError({ code: "23505", message: "duplicate key value" }), "duplicate");
  assert.equal(classifyDriverError({ message: "unique constraint x" }), "duplicate");
  assert.equal(isDuplicateError({ code: "23505", message: "" }), true);
});

test("fk / rls / unknown classify safely", () => {
  assert.equal(classifyDriverError({ code: "23503", message: "foreign key constraint" }), "conflict");
  assert.equal(classifyDriverError({ code: "42501", message: "row-level security" }), "permission");
  assert.equal(classifyDriverError({ code: "XX000", message: "boom" }), "unknown");
  assert.equal(classifyDriverError(null), "unknown");
  assert.equal(classifyDriverError(undefined), "unknown");
});
