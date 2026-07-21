// Versioned front-office capability model: fails CLOSED when the probe is
// unavailable, a field is malformed, OR the installed version is too old, and
// the missing-migration hints point at the right files.
import test from "node:test";
import assert from "node:assert/strict";
import {
  allCapabilitiesReady,
  FALLBACK_CAPABILITIES,
  isCapabilityReady,
  missingCapabilityMigrations,
  parseCapabilities,
  REQUIRED_CAPABILITY_VERSION,
} from "../lib/front-office/capabilities";

test("fallback disables everything except the pure client feature", () => {
  assert.deepEqual(FALLBACK_CAPABILITIES.reservationCommands, { available: true, version: 1 });
  assert.equal(FALLBACK_CAPABILITIES.checkoutBalanceOverride.available, false);
  assert.equal(FALLBACK_CAPABILITIES.roleAuthorization.available, false);
  assert.ok(!allCapabilitiesReady(FALLBACK_CAPABILITIES));
});

test("parseCapabilities coerces {available,version} and fails closed on garbage", () => {
  const caps = parseCapabilities({
    checkoutBalanceOverride: { available: true, version: 2 },
    invoiceReconciliationV2: { available: "yes", version: 2 }, // available not boolean-true
    viewProfilesPersistence: { available: true, version: "1" }, // version not number
  });
  assert.deepEqual(caps.checkoutBalanceOverride, { available: true, version: 2 });
  assert.equal(caps.invoiceReconciliationV2.available, false, "non-true available → false");
  assert.equal(caps.viewProfilesPersistence.version, 0, "non-number version → 0");
  for (const bad of [null, undefined, "x", 42, []]) {
    const parsed = parseCapabilities(bad);
    assert.equal(parsed.roleAuthorization.available, false);
    assert.equal(parsed.roleAuthorization.version, 0);
  }
});

test("an OLD version is NOT ready even when available (fail closed on version)", () => {
  const caps = parseCapabilities({
    roleAuthorization: { available: true, version: 1 }, // hardening requires 2
    checkoutBalanceOverride: { available: true, version: 1 }, // requires 2
    invoiceReconciliationV2: { available: true, version: 1 }, // requires 2
    viewProfilesPersistence: { available: true, version: 1 },
  });
  assert.equal(isCapabilityReady(caps, "roleAuthorization"), false, "v1 < required v2");
  assert.equal(isCapabilityReady(caps, "checkoutBalanceOverride"), false);
  assert.equal(isCapabilityReady(caps, "invoiceReconciliationV2"), false);
  assert.equal(isCapabilityReady(caps, "viewProfilesPersistence"), true);
  const files = missingCapabilityMigrations(caps);
  assert.ok(files.some((f) => /front_office_role_authorization_hardening/.test(f)));
  assert.ok(files.some((f) => /invoice_folio_reconciliation/.test(f)));
});

test("all-at-required-version is fully ready with no missing migrations", () => {
  const caps = parseCapabilities({
    roleAuthorization: { available: true, version: REQUIRED_CAPABILITY_VERSION.roleAuthorization },
    checkoutBalanceOverride: { available: true, version: 2 },
    invoiceReconciliationV2: { available: true, version: 2 },
    viewProfilesPersistence: { available: true, version: 1 },
  });
  assert.ok(allCapabilitiesReady(caps));
  assert.deepEqual(missingCapabilityMigrations(caps), []);
});

test("an available-but-old capability still lists its migration (not ready)", () => {
  const files = missingCapabilityMigrations(FALLBACK_CAPABILITIES);
  assert.ok(files.length >= 2);
});
