// Application-level readiness model. The repository code expects database
// capabilities that may not exist in a given deployment yet (the production
// migration history is incomplete relative to the schema). Rather than trusting
// the migration-history table, a narrowly-scoped read-only RPC probes the ACTUAL
// required objects/signatures and reports them here.
//
// Everything fails CLOSED: when a capability is unavailable the corresponding
// feature is disabled and (for owner/manager) a "database migration required"
// warning is shown — never a silent downgrade to an unsafe direct write.

export type FrontOfficeCapabilities = {
  /** The shared reservation-command UI — a client feature, always available. */
  reservationCommands: boolean;
  /** 4-arg checkout_reservation(..., p_override_reason) + checkout_balance_overrides. */
  checkoutBalanceOverride: boolean;
  /** issue_invoice / create_credit_note reconciliation RPCs. */
  invoiceReconciliationV2: boolean;
  /** user_view_profiles table for saved column/filter profiles. */
  viewProfilesPersistence: boolean;
  /** front_office_role_authorization: role helpers + pristine-delete RPC. */
  roleAuthorization: boolean;
};

/** The fail-closed baseline: only the pure client feature is on. Used whenever
 *  the capability probe itself is unavailable (migration not applied at all). */
export const FALLBACK_CAPABILITIES: FrontOfficeCapabilities = {
  reservationCommands: true,
  checkoutBalanceOverride: false,
  invoiceReconciliationV2: false,
  viewProfilesPersistence: false,
  roleAuthorization: false,
};

/** Map a raw probe result (jsonb from the capability RPC) to the typed model.
 *  Any missing / non-boolean field fails closed to `false`. */
export function parseCapabilities(raw: unknown): FrontOfficeCapabilities {
  const obj = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const flag = (key: keyof FrontOfficeCapabilities): boolean => obj[key] === true;
  return {
    reservationCommands: true, // pure client feature — always on
    checkoutBalanceOverride: flag("checkoutBalanceOverride"),
    invoiceReconciliationV2: flag("invoiceReconciliationV2"),
    viewProfilesPersistence: flag("viewProfilesPersistence"),
    roleAuthorization: flag("roleAuthorization"),
  };
}

/** The migration filenames an owner/manager must apply to light up each missing
 *  capability. Shown in the readiness warning — normal users never see these. */
export const CAPABILITY_MIGRATIONS: Record<keyof FrontOfficeCapabilities, string | null> = {
  reservationCommands: null,
  checkoutBalanceOverride: "202607170008_invoice_folio_reconciliation.sql",
  invoiceReconciliationV2: "202607170008_invoice_folio_reconciliation.sql",
  viewProfilesPersistence: "20260720102851_user_view_profiles.sql",
  roleAuthorization: "20260720_front_office_role_authorization.sql",
};

/** The distinct migration files still required by any missing capability. */
export function missingCapabilityMigrations(caps: FrontOfficeCapabilities): string[] {
  const files = new Set<string>();
  (Object.keys(caps) as (keyof FrontOfficeCapabilities)[]).forEach((key) => {
    if (!caps[key]) {
      const file = CAPABILITY_MIGRATIONS[key];
      if (file) files.add(file);
    }
  });
  return [...files];
}

export function allCapabilitiesReady(caps: FrontOfficeCapabilities): boolean {
  return (Object.keys(caps) as (keyof FrontOfficeCapabilities)[]).every((key) => caps[key]);
}
