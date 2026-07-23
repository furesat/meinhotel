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
    roleAuthorization: { available: true, version: 1 }, // hardening+corrections require 3
    checkoutBalanceOverride: { available: true, version: 1 }, // requires 2
    invoiceReconciliationV2: { available: true, version: 1 }, // requires 2
    viewProfilesPersistence: { available: true, version: 1 },
  });
  assert.equal(isCapabilityReady(caps, "roleAuthorization"), false, "v1 < required v3");
  assert.equal(isCapabilityReady(caps, "checkoutBalanceOverride"), false);
  assert.equal(isCapabilityReady(caps, "invoiceReconciliationV2"), false);
  assert.equal(isCapabilityReady(caps, "viewProfilesPersistence"), true);
  const files = missingCapabilityMigrations(caps);
  assert.ok(files.some((f) => /front_office_role_authorization_hardening/.test(f)));
  assert.ok(files.some((f) => /invoice_folio_reconciliation/.test(f)));
});

test("roleAuthorization requires v3 — the hardening (v2) alone is NOT enough", () => {
  assert.equal(REQUIRED_CAPABILITY_VERSION.roleAuthorization, 3, "corrections bump the requirement to 3");
  const onlyHardening = parseCapabilities({
    roleAuthorization: { available: true, version: 2 }, // hardening applied, corrections NOT
    checkoutBalanceOverride: { available: true, version: 2 },
    invoiceReconciliationV2: { available: true, version: 2 },
    viewProfilesPersistence: { available: true, version: 1 },
  });
  assert.equal(isCapabilityReady(onlyHardening, "roleAuthorization"), false, "v2 < required v3");
  const files = missingCapabilityMigrations(onlyHardening);
  assert.ok(files.some((f) => /front_office_authz_hardening_corrections/.test(f)), "hints the corrections migration");
});

test("missing-capability hints are the FULL ordered dependency sequence, deduped", () => {
  // Nothing ready → every capability's ordered migration list, merged + deduped
  // into chronological (safe) apply order with no repeats.
  const files = missingCapabilityMigrations(FALLBACK_CAPABILITIES);
  assert.deepEqual(files, [...files].sort(), "returned in chronological apply order");
  assert.equal(new Set(files).size, files.length, "no duplicate filenames across capabilities");
  // 202607170008 is shared by checkout + reconciliation → appears exactly once.
  assert.equal(files.filter((f) => /202607170008_invoice_folio_reconciliation\.sql/.test(f)).length, 1);
  // roleAuthorization contributes all three of its ordered migrations.
  for (const f of [
    "20260720142531_front_office_role_authorization.sql",
    "20260721054426_front_office_role_authorization_hardening.sql",
    "20260721160000_front_office_authz_hardening_corrections.sql",
  ]) {
    assert.ok(files.includes(f), `${f} listed`);
  }
});

test("all-at-required-version is fully ready with no missing migrations", () => {
  const caps = parseCapabilities({
    roleAuthorization: { available: true, version: REQUIRED_CAPABILITY_VERSION.roleAuthorization },
    checkoutBalanceOverride: { available: true, version: 2 },
    invoiceReconciliationV2: { available: true, version: 2 },
    viewProfilesPersistence: { available: true, version: 1 },
    financialTransactions: { available: true, version: REQUIRED_CAPABILITY_VERSION.financialTransactions },
    posAtomicProductItems: { available: true, version: REQUIRED_CAPABILITY_VERSION.posAtomicProductItems },
    posAtomicBasket: { available: true, version: REQUIRED_CAPABILITY_VERSION.posAtomicBasket },
  });
  assert.ok(allCapabilitiesReady(caps));
  assert.deepEqual(missingCapabilityMigrations(caps), []);
});

test("financialTransactions requires v4 and points at all four financial migrations", () => {
  assert.equal(REQUIRED_CAPABILITY_VERSION.financialTransactions, 4, "shared source-allocation bumps it to v4");
  // v3 (POS/correction integrity applied, source-allocation NOT) is no longer ready.
  const onlyV3 = parseCapabilities({ financialTransactions: { available: true, version: 3 } });
  assert.equal(isCapabilityReady(onlyV3, "financialTransactions"), false, "v3 < required v4");
  const filesV3 = missingCapabilityMigrations(onlyV3);
  assert.ok(filesV3.some((f) => /front_office_folio_source_allocation_integrity/.test(f)), "hints the source-allocation migration");
  // v4 available → ready.
  const v4 = parseCapabilities({ financialTransactions: { available: true, version: 4 } });
  assert.equal(isCapabilityReady(v4, "financialTransactions"), true, "v4 available → ready");
  // Fully unavailable → all four financial migrations listed, in chronological order.
  const off = parseCapabilities({ financialTransactions: { available: false, version: 0 } });
  const files = missingCapabilityMigrations(off);
  assert.ok(files.some((f) => /front_office_financial_transaction_hardening/.test(f)), "hints the hardening migration");
  assert.ok(files.some((f) => /front_office_financial_idempotency_corrections/.test(f)), "hints the idempotency migration");
  assert.ok(files.some((f) => /front_office_pos_and_correction_integrity/.test(f)), "hints the POS/correction integrity migration");
  assert.ok(files.some((f) => /front_office_folio_source_allocation_integrity/.test(f)), "hints the source-allocation migration");
});

test("an available-but-old capability still lists its migration (not ready)", () => {
  const files = missingCapabilityMigrations(FALLBACK_CAPABILITIES);
  assert.ok(files.length >= 2);
});
