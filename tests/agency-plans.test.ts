import test from "node:test";
import assert from "node:assert/strict";
import { planAvailableForAgency } from "../lib/booking/search";

// The single rule behind agency pricing: generic plans sell everywhere,
// an agency's private plans sell only in that agency's context.

test("generic plans (no agency) sell on every channel", () => {
  assert.equal(planAvailableForAgency(null, null), true);
  assert.equal(planAvailableForAgency(undefined, "agency-1"), true);
  assert.equal(planAvailableForAgency(null, "agency-1"), true);
});

test("an agency's plan sells only in that agency's context", () => {
  assert.equal(planAvailableForAgency("agency-1", "agency-1"), true);
  assert.equal(planAvailableForAgency("agency-1", "agency-2"), false);
});

test("agency-private plans never leak to direct (no-agency) sales", () => {
  assert.equal(planAvailableForAgency("agency-1", null), false);
  assert.equal(planAvailableForAgency("agency-1", undefined), false);
});
