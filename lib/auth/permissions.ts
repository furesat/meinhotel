// ONE canonical role→permission model for the whole application.
//
// This pure module is the single source of truth shared by the UI (shared
// reservation-command registry, toolbars, menus) and the server-facing code
// (server actions call `requireHotelPermission`, which resolves the role from
// the authenticated session and asks THIS matrix). The database migration
// `front_office_role_authorization` mirrors the same role sets in
// `has_hotel_role(...)` checks so RLS and RPCs agree with the application.
//
// Fail-closed by design: an unknown, empty or malformed role has NO permissions.
// Hiding a button is never authorization — every sensitive path re-checks here
// (client) and again on the server.

/** The hotel-member roles, exactly as stored in `hotel_members.role`
 *  (see 202607020001_team_roles_member_add.sql). */
export const HOTEL_MEMBER_ROLES = [
  "owner",
  "manager",
  "front_office",
  "housekeeping",
  "accounting",
  "staff",
] as const;

export type HotelMemberRole = (typeof HOTEL_MEMBER_ROLES)[number];

export function isHotelMemberRole(value: unknown): value is HotelMemberRole {
  return typeof value === "string" && (HOTEL_MEMBER_ROLES as readonly string[]).includes(value);
}

/** Explicit permission keys. Every sensitive operation maps to exactly one. */
export type HotelPermission =
  | "reservation.read"
  | "reservation.create"
  | "reservation.edit"
  | "reservation.change_status"
  | "reservation.check_in"
  | "reservation.check_out"
  | "reservation.cancel"
  | "reservation.no_show"
  | "reservation.reinstate"
  | "reservation.undo_check_in"
  | "reservation.undo_check_out"
  | "reservation.hard_delete"
  | "guest.privacy"
  | "reservation.pricing_edit"
  | "reservation.pricing_override"
  | "reservation.discount_apply"
  | "reservation.reprice"
  | "reservation.pricing_post"
  // ── commercial pricing administration (price codes / contracts / agencies) ──
  | "rates.read"
  | "rates.manage"
  | "rates.approve"
  | "contract.read"
  | "contract.manage"
  | "contract.approve"
  | "agency.read"
  | "agency.manage"
  | "pricing.audit_read"
  | "room.assign"
  | "room.unassign"
  | "room.change"
  | "room.update_housekeeping"
  | "housekeeping.assign"
  | "folio.read"
  | "folio.add_charge"
  | "folio.lock"
  | "folio.unlock"
  | "payment.read"
  | "payment.create"
  | "payment.refund"
  | "cash.close"
  | "cash.review"
  | "invoice.read"
  | "invoice.create_draft"
  | "invoice.edit_draft"
  | "invoice.issue"
  | "invoice.credit"
  | "checkout.override_balance"
  | "night_audit.run"
  | "view_profile.personal_manage"
  | "view_profile.hotel_manage";

const ALL_ROLES = HOTEL_MEMBER_ROLES;

/**
 * The authoritative matrix: for each permission, the roles that hold it. This
 * shape (permission → allowed roles) is deliberately chosen because it reads as
 * an access-control list and is trivial to audit against the baseline policy.
 *
 * Baseline policy (docs/front-office-role-security-acceptance.md documents every
 * intentional deviation):
 *  - owner / manager: full operational + financial authority.
 *  - front_office: operational reservation + room + normal folio/payment + draft
 *    invoices; NOT hard-delete, checkout override, invoice issue/credit, folio
 *    lock/unlock, refunds, or hotel-profile administration.
 *  - accounting: full financial authority (folio/payment/invoice/credit/refund/
 *    lock/checkout override) + read; NOT room operations or reservation writes.
 *  - housekeeping: reservation read + housekeeping room-state only.
 *  - staff: lowest-privilege; read + own personal view only.
 */
export const PERMISSION_MATRIX: Record<HotelPermission, readonly HotelMemberRole[]> = {
  // ── reservations ──────────────────────────────────────────────────────────
  "reservation.read": ALL_ROLES,
  "reservation.create": ["owner", "manager", "front_office"],
  "reservation.edit": ["owner", "manager", "front_office"],
  "reservation.change_status": ["owner", "manager", "front_office"],
  "reservation.check_in": ["owner", "manager", "front_office"],
  "reservation.check_out": ["owner", "manager", "front_office"],
  "reservation.cancel": ["owner", "manager", "front_office"],
  "reservation.no_show": ["owner", "manager", "front_office"],
  // Lifecycle corrections (reopen_pms_reservation). Undoing a check-out reopens
  // a settled folio, so it is manager-grade; the other two are desk duties.
  "reservation.reinstate": ["owner", "manager", "front_office"],
  "reservation.undo_check_in": ["owner", "manager", "front_office"],
  "reservation.undo_check_out": ["owner", "manager"],
  "reservation.hard_delete": ["owner", "manager"],
  "guest.privacy": ["owner", "manager"],
  "reservation.pricing_edit": ["owner", "manager", "front_office"],
  "reservation.pricing_override": ["owner", "manager"],
  "reservation.discount_apply": ["owner", "manager", "front_office"],
  // Repricing confirmed reservations is a manager-grade commercial action.
  "reservation.reprice": ["owner", "manager"],
  // Posting nightly accommodation to the folio — desk + accounting.
  "reservation.pricing_post": ["owner", "manager", "front_office", "accounting"],
  // ── commercial pricing administration ──────────────────────────────────────
  // Reading valid commercial configuration: desk + accounting may consult it.
  "rates.read": ["owner", "manager", "front_office", "accounting"],
  "contract.read": ["owner", "manager", "front_office", "accounting"],
  "agency.read": ["owner", "manager", "front_office", "accounting"],
  // Editing/approving price codes, contracts and agencies is management-only —
  // front office selects, it does not author or approve commercial terms.
  "rates.manage": ["owner", "manager"],
  "rates.approve": ["owner", "manager"],
  "contract.manage": ["owner", "manager"],
  "contract.approve": ["owner", "manager"],
  "agency.manage": ["owner", "manager"],
  // Pricing audit history — management + accounting.
  "pricing.audit_read": ["owner", "manager", "accounting"],
  // ── rooms ─────────────────────────────────────────────────────────────────
  "room.assign": ["owner", "manager", "front_office"],
  "room.unassign": ["owner", "manager", "front_office"],
  "room.change": ["owner", "manager", "front_office"],
  // Front office manages housekeeping state at the desk; housekeeping owns it.
  "room.update_housekeeping": ["owner", "manager", "front_office", "housekeeping"],
  // Distributing the day's rooms between attendants — supervisor/desk duty.
  "housekeeping.assign": ["owner", "manager", "front_office"],
  // ── folio ─────────────────────────────────────────────────────────────────
  "folio.read": ["owner", "manager", "front_office", "accounting"],
  "folio.add_charge": ["owner", "manager", "front_office", "accounting"],
  "folio.lock": ["owner", "manager", "accounting"],
  // Unlocking a financial folio is the more sensitive half — never front_office.
  "folio.unlock": ["owner", "manager", "accounting"],
  // ── payments ──────────────────────────────────────────────────────────────
  "payment.read": ["owner", "manager", "front_office", "accounting"],
  "payment.create": ["owner", "manager", "front_office", "accounting"],
  "payment.refund": ["owner", "manager", "accounting"],
  // Counting and closing one's own cash drawer; reviewing every cashier's
  // report and over/short is management + accounting.
  "cash.close": ["owner", "manager", "front_office", "accounting"],
  "cash.review": ["owner", "manager", "accounting"],
  // ── invoices ──────────────────────────────────────────────────────────────
  "invoice.read": ["owner", "manager", "front_office", "accounting"],
  // Draft manipulation is pre-fiscal; front office builds drafts at the desk
  // (intentional deviation — documented). Issue/credit stay accounting-grade.
  "invoice.create_draft": ["owner", "manager", "front_office", "accounting"],
  "invoice.edit_draft": ["owner", "manager", "front_office", "accounting"],
  "invoice.issue": ["owner", "manager", "accounting"],
  "invoice.credit": ["owner", "manager", "accounting"],
  // ── checkout override ─────────────────────────────────────────────────────
  "checkout.override_balance": ["owner", "manager", "accounting"],
  // ── night audit (gün sonu) ─────────────────────────────────────────────────
  // Closing the day is a desk duty (night auditor = front office) and mirrors
  // the night_audits RLS in 20260924120000_night_audit.sql.
  "night_audit.run": ["owner", "manager", "front_office"],
  // ── view profiles ─────────────────────────────────────────────────────────
  // Everyone manages their OWN personal view (RLS-scoped to the user).
  "view_profile.personal_manage": ALL_ROLES,
  "view_profile.hotel_manage": ["owner", "manager"],
};

/**
 * The single permission check. Fail-closed: a role that is not one of the six
 * known hotel-member roles (empty string, `undefined`, a spoofed value) holds
 * NO permission. Never widen this to treat an unknown role as privileged.
 */
export function hasPermission(role: unknown, permission: HotelPermission): boolean {
  if (!isHotelMemberRole(role)) return false;
  const allowed = PERMISSION_MATRIX[permission];
  if (!allowed) return false; // unknown permission key → deny
  return allowed.includes(role);
}

/** All permissions a role holds — handy for tests and debugging, never a gate. */
export function permissionsForRole(role: unknown): HotelPermission[] {
  if (!isHotelMemberRole(role)) return [];
  return (Object.keys(PERMISSION_MATRIX) as HotelPermission[]).filter((permission) =>
    PERMISSION_MATRIX[permission].includes(role),
  );
}

/** Roles that hold a permission — mirrors the array passed to `has_hotel_role`. */
export function rolesWithPermission(permission: HotelPermission): readonly HotelMemberRole[] {
  return PERMISSION_MATRIX[permission] ?? [];
}
