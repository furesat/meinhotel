// SQL ↔ TypeScript authorization reconciliation.
//
// The database enforces role sets in HARDCODED arrays inside the hardening
// migration's triggers/RPCs (enforce_reservation_authz, enforce_invoice_authz,
// enforce_payment_authz, set_room_housekeeping_status, set_reservation_folio_lock,
// checkout_reservation, delete_pristine_reservation) and the role-aware RLS. This
// fixture mirrors those SQL arrays; the test asserts they equal the canonical
// TypeScript PERMISSION_MATRIX. A future change to the matrix that is NOT mirrored
// in the migration (and here) FAILS this test — keeping both layers in lockstep.
import test from "node:test";
import assert from "node:assert/strict";
import {
  rolesWithPermission,
  type HotelMemberRole,
  type HotelPermission,
} from "../lib/auth/permissions";

// The role set the DATABASE enforces for each permission (see migration
// 20260721054426_front_office_role_authorization_hardening.sql).
const SQL_ENFORCED: Partial<Record<HotelPermission, HotelMemberRole[]>> = {
  // enforce_reservation_authz — operational lifecycle + create/edit
  "reservation.create": ["owner", "manager", "front_office"],
  "reservation.edit": ["owner", "manager", "front_office"],
  "reservation.check_in": ["owner", "manager", "front_office"],
  "reservation.cancel": ["owner", "manager", "front_office"],
  "reservation.no_show": ["owner", "manager", "front_office"],
  // checkout_reservation — normal (zero-balance) path
  "reservation.check_out": ["owner", "manager", "front_office"],
  // delete_pristine_reservation
  "reservation.hard_delete": ["owner", "manager"],
  // set_room_housekeeping_status
  "room.update_housekeeping": ["owner", "manager", "front_office", "housekeeping"],
  // create_folio_charge / create_product_folio_charge RPC (folio is RPC-only)
  "folio.add_charge": ["owner", "manager", "front_office", "accounting"],
  // set_reservation_folio_lock (+ reservation trigger folio branch)
  "folio.lock": ["owner", "manager", "accounting"],
  "folio.unlock": ["owner", "manager", "accounting"],
  // enforce_payment_authz
  "payment.create": ["owner", "manager", "front_office", "accounting"],
  "payment.refund": ["owner", "manager", "accounting"],
  // enforce_invoice_authz + role-aware invoices/invoice_items RLS + draft-role triggers
  "invoice.create_draft": ["owner", "manager", "front_office", "accounting"],
  "invoice.edit_draft": ["owner", "manager", "front_office", "accounting"],
  "invoice.issue": ["owner", "manager", "accounting"],
  "invoice.credit": ["owner", "manager", "accounting"],
  // checkout_reservation override path
  "checkout.override_balance": ["owner", "manager", "accounting"],
  // user_view_profiles RLS (hotel-scope writes)
  "view_profile.hotel_manage": ["owner", "manager"],
};

test("every SQL-enforced permission matches the TypeScript PERMISSION_MATRIX", () => {
  for (const [permission, sqlRoles] of Object.entries(SQL_ENFORCED) as [HotelPermission, HotelMemberRole[]][]) {
    const tsRoles = [...rolesWithPermission(permission)].sort();
    assert.deepEqual(
      [...sqlRoles].sort(),
      tsRoles,
      `SQL role set for ${permission} must match the TypeScript matrix`,
    );
  }
});

test("the reconciliation fixture covers every sensitive permission the audit requires", () => {
  const required: HotelPermission[] = [
    "reservation.create", "reservation.edit", "reservation.check_in", "reservation.check_out",
    "reservation.cancel", "reservation.no_show", "reservation.hard_delete",
    "room.update_housekeeping", "folio.add_charge", "folio.lock", "folio.unlock",
    "payment.create", "payment.refund",
    "invoice.create_draft", "invoice.edit_draft", "invoice.issue", "invoice.credit",
    "checkout.override_balance", "view_profile.hotel_manage",
  ];
  for (const permission of required) {
    assert.ok(SQL_ENFORCED[permission], `${permission} must be reconciled against SQL`);
  }
});
