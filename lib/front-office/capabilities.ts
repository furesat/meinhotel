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
  financialTransactions: CapabilityState;
  /** Atomic Bar POS catalog product-item posting (add_pos_product_items RPC). */
  posAtomicProductItems: CapabilityState;
  /** Atomic Bar POS complete-basket save — catalog + manual + notes in ONE
   *  transaction (save_pos_basket RPC + pos_check_items.notes column). */
  posAtomicBasket: CapabilityState;
};

export type FrontOfficeCapabilityKey = keyof FrontOfficeCapabilities;

/** Minimum version each capability must report to be considered "ready". A lower
 *  installed version means the deployment predates a required security fix. */
export const REQUIRED_CAPABILITY_VERSION: Record<FrontOfficeCapabilityKey, number> = {
  reservationCommands: 1,
  roleAuthorization: 3, // hardening (2) + authz-hardening corrections (3)
  checkoutBalanceOverride: 2,
  invoiceReconciliationV2: 2,
  viewProfilesPersistence: 1,
  financialTransactions: 4, // v4: shared source-allocation pool across corrections + transfers, charge-only source eligibility, source-anchored transfers
  posAtomicProductItems: 1,
  posAtomicBasket: 2, // v2: corrected custom-price/manual accounting model (20260723120000)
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
  financialTransactions: OFF,
  posAtomicProductItems: OFF,
  posAtomicBasket: OFF,
};

const KEYS: FrontOfficeCapabilityKey[] = [
  "reservationCommands",
  "roleAuthorization",
  "checkoutBalanceOverride",
  "invoiceReconciliationV2",
  "viewProfilesPersistence",
  "financialTransactions",
  "posAtomicProductItems",
  "posAtomicBasket",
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

/** The migration filenames an owner/manager must apply — in dependency order — to
 *  light up each capability. A capability can need MORE than one migration; the
 *  array is ordered so an operator applies them front-to-back. Filenames are
 *  timestamp-prefixed, so array order == chronological (safe) apply order. */
export const CAPABILITY_MIGRATIONS: Record<FrontOfficeCapabilityKey, string[]> = {
  reservationCommands: [],
  roleAuthorization: [
    "20260720142531_front_office_role_authorization.sql",
    "20260721054426_front_office_role_authorization_hardening.sql",
    "20260721160000_front_office_authz_hardening_corrections.sql",
  ],
  checkoutBalanceOverride: [
    "202607170008_invoice_folio_reconciliation.sql",
    "20260719133927_invoice_folio_reconciliation_corrections.sql",
  ],
  invoiceReconciliationV2: [
    "202607170008_invoice_folio_reconciliation.sql",
    "20260719133927_invoice_folio_reconciliation_corrections.sql",
  ],
  viewProfilesPersistence: ["20260720102851_user_view_profiles.sql"],
  financialTransactions: [
    "20260721170000_front_office_financial_transaction_hardening.sql",
    "20260721180000_front_office_financial_idempotency_corrections.sql",
    "20260721190000_front_office_pos_and_correction_integrity.sql",
    "20260721200000_front_office_folio_source_allocation_integrity.sql",
  ],
  posAtomicProductItems: ["20260722130000_pos_atomic_product_items.sql"],
  // v1 installs the RPC; v2 corrects its custom-price/manual accounting model.
  // An environment that only applied v1 fails closed until v2 is applied.
  posAtomicBasket: [
    "20260722140000_pos_atomic_basket.sql",
    "20260723120000_pos_atomic_basket_accounting_correction.sql",
  ],
};

/** Migration files still required by any not-ready capability, DEDUPED while
 *  preserving the safe (chronological) apply order across all capabilities. */
export function missingCapabilityMigrations(caps: FrontOfficeCapabilities): string[] {
  const files = new Set<string>();
  for (const key of KEYS) {
    if (!isCapabilityReady(caps, key)) {
      for (const file of CAPABILITY_MIGRATIONS[key]) files.add(file);
    }
  }
  // Filenames are timestamp-prefixed → lexical sort == dependency/apply order.
  return [...files].sort();
}

export function allCapabilitiesReady(caps: FrontOfficeCapabilities): boolean {
  return KEYS.every((key) => isCapabilityReady(caps, key));
}
