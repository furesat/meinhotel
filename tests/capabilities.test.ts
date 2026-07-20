// Front-office capability / readiness model: everything fails CLOSED when the
// probe is unavailable or a field is missing, and the missing-migration hints
// point the owner at the right files.
import test from "node:test";
import assert from "node:assert/strict";
import {
  allCapabilitiesReady,
  FALLBACK_CAPABILITIES,
  missingCapabilityMigrations,
  parseCapabilities,
} from "../lib/front-office/capabilities";

test("fallback capabilities disable everything except the pure client feature", () => {
  assert.equal(FALLBACK_CAPABILITIES.reservationCommands, true);
  assert.equal(FALLBACK_CAPABILITIES.checkoutBalanceOverride, false);
  assert.equal(FALLBACK_CAPABILITIES.invoiceReconciliationV2, false);
  assert.equal(FALLBACK_CAPABILITIES.viewProfilesPersistence, false);
  assert.equal(FALLBACK_CAPABILITIES.roleAuthorization, false);
});

test("parseCapabilities fails closed for missing / non-boolean fields", () => {
  const caps = parseCapabilities({ checkoutBalanceOverride: "yes", viewProfilesPersistence: 1 });
  assert.equal(caps.checkoutBalanceOverride, false, "truthy-but-not-true → false");
  assert.equal(caps.viewProfilesPersistence, false);
  assert.equal(caps.reservationCommands, true);
  // null / garbage input → all-false-except-commands
  for (const bad of [null, undefined, "x", 42, []]) {
    const parsed = parseCapabilities(bad);
    assert.equal(parsed.checkoutBalanceOverride, false);
    assert.equal(parsed.roleAuthorization, false);
  }
});

test("parseCapabilities passes through explicit true", () => {
  const caps = parseCapabilities({
    checkoutBalanceOverride: true,
    invoiceReconciliationV2: true,
    viewProfilesPersistence: true,
    roleAuthorization: true,
  });
  assert.ok(allCapabilitiesReady(caps));
});

test("missingCapabilityMigrations lists the files for the missing capabilities only", () => {
  const partial = parseCapabilities({
    checkoutBalanceOverride: true,
    invoiceReconciliationV2: true,
    viewProfilesPersistence: false, // missing
    roleAuthorization: false, // missing
  });
  const files = missingCapabilityMigrations(partial);
  assert.ok(files.some((f) => /user_view_profiles/.test(f)), "view-profiles migration listed");
  assert.ok(files.some((f) => /front_office_role_authorization/.test(f)), "role-authz migration listed");
  assert.ok(!files.some((f) => /invoice_folio/.test(f)), "ready capability's migration not listed");
});

test("a fully-missing deployment reports every migration except the pure feature", () => {
  const files = missingCapabilityMigrations(FALLBACK_CAPABILITIES);
  assert.ok(files.length >= 2);
  assert.ok(!allCapabilitiesReady(FALLBACK_CAPABILITIES));
});
