// Application-level readiness model. The repository code expects database
// capabilities that may not exist in a given deployment yet. Rather than trusting
// the migration-history table, a narrowly-scoped read-only RPC probes the ACTUAL
// required objects/signatures AND reports a migration-owned VERSION per capability
// (from the application_capabilities registry). An older same-named function can
// no longer masquerade as a newer capability.
//
// Everything fails CLOSED: when a capability is unavailable or its version is too
// old, the feature is disabled and (for owner/manager) a "database migration
// required" warning is shown — never a silent downgrade to an unsafe direct write.

export type CapabilityState = {
  /** The required objects/signatures actually exist. */
  available: boolean;
  /** Migration-owned version (0 when the capability is not installed). */
  version: number;
};

export type FrontOfficeCapabilities = {
  reservationCommands: CapabilityState;
  roleAuthorization: CapabilityState;
  checkoutBalanceOverride: CapabilityState;
  invoiceReconciliationV2: CapabilityState;
  viewProfilesPersistence: CapabilityState;
};

export type FrontOfficeCapabilityKey = keyof FrontOfficeCapabilities;

/** Minimum version each capability must report to be considered "ready". A lower
 *  installed version means the deployment predates a required security fix. */
export const REQUIRED_CAPABILITY_VERSION: Record<FrontOfficeCapabilityKey, number> = {
  reservationCommands: 1,
  roleAuthorization: 2, // the hardening migration
  checkoutBalanceOverride: 2,
  invoiceReconciliationV2: 2,
  viewProfilesPersistence: 1,
};

const OFF: CapabilityState = { available: false, version: 0 };

/** The fail-closed baseline: only the pure client feature is on. Used whenever
 *  the capability probe itself is unavailable (nothing migrated). */
export const FALLBACK_CAPABILITIES: FrontOfficeCapabilities = {
  reservationCommands: { available: true, version: 1 },
  roleAuthorization: OFF,
  checkoutBalanceOverride: OFF,
  invoiceReconciliationV2: OFF,
  viewProfilesPersistence: OFF,
};

const KEYS: FrontOfficeCapabilityKey[] = [
  "reservationCommands",
  "roleAuthorization",
  "checkoutBalanceOverride",
  "invoiceReconciliationV2",
  "viewProfilesPersistence",
];

function coerceState(raw: unknown): CapabilityState {
  if (!raw || typeof raw !== "object") return OFF;
  const obj = raw as Record<string, unknown>;
  const available = obj.available === true;
  const version = typeof obj.version === "number" && Number.isFinite(obj.version) ? obj.version : 0;
  return { available, version };
}

/** Map a raw probe result (jsonb from the capability RPC) to the typed model.
 *  Any missing / malformed field fails closed. */
export function parseCapabilities(raw: unknown): FrontOfficeCapabilities {
  const obj = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const out = {} as FrontOfficeCapabilities;
  for (const key of KEYS) {
    out[key] = key === "reservationCommands"
      ? { available: true, version: Math.max(1, coerceState(obj[key]).version) }
      : coerceState(obj[key]);
  }
  return out;
}

/** A capability is READY only when it is available AND at the required version. */
export function isCapabilityReady(
  caps: FrontOfficeCapabilities,
  key: FrontOfficeCapabilityKey,
): boolean {
  const state = caps[key];
  return state.available && state.version >= REQUIRED_CAPABILITY_VERSION[key];
}

/** The migration filenames an owner/manager must apply to light up each capability. */
export const CAPABILITY_MIGRATIONS: Record<FrontOfficeCapabilityKey, string | null> = {
  reservationCommands: null,
  roleAuthorization: "20260721054426_front_office_role_authorization_hardening.sql",
  checkoutBalanceOverride: "202607170008_invoice_folio_reconciliation.sql",
  invoiceReconciliationV2: "202607170008_invoice_folio_reconciliation.sql",
  viewProfilesPersistence: "20260720102851_user_view_profiles.sql",
};

/** Migration files still required by any not-ready capability. */
export function missingCapabilityMigrations(caps: FrontOfficeCapabilities): string[] {
  const files = new Set<string>();
  for (const key of KEYS) {
    if (!isCapabilityReady(caps, key)) {
      const file = CAPABILITY_MIGRATIONS[key];
      if (file) files.add(file);
    }
  }
  return [...files];
}

export function allCapabilitiesReady(caps: FrontOfficeCapabilities): boolean {
  return KEYS.every((key) => isCapabilityReady(caps, key));
}
