// Canonical role→permission matrix: every role's grants match the baseline
// policy, and any non-role value is denied everything (fail-closed).
import test from "node:test";
import assert from "node:assert/strict";
import {
  HOTEL_MEMBER_ROLES,
  hasPermission,
  isHotelMemberRole,
  permissionsForRole,
  PERMISSION_MATRIX,
  rolesWithPermission,
  type HotelPermission,
} from "../lib/auth/permissions";

test("every permission lists only known roles, no duplicates", () => {
  for (const [permission, roles] of Object.entries(PERMISSION_MATRIX)) {
    const seen = new Set<string>();
    for (const role of roles) {
      assert.ok(HOTEL_MEMBER_ROLES.includes(role), `${permission}: unknown role ${role}`);
      assert.ok(!seen.has(role), `${permission}: duplicate role ${role}`);
      seen.add(role);
    }
  }
});

test("unknown / empty / malformed roles are denied everything (fail-closed)", () => {
  for (const bad of ["", "admin", "ADMIN", "root", "owner ", undefined, null, 0, {}, [] as unknown]) {
    assert.equal(isHotelMemberRole(bad), false);
    assert.equal(permissionsForRole(bad).length, 0);
    for (const permission of Object.keys(PERMISSION_MATRIX) as HotelPermission[]) {
      assert.equal(hasPermission(bad, permission), false, `${String(bad)} must not hold ${permission}`);
    }
  }
});

test("an unknown permission key is denied even for owner", () => {
  assert.equal(hasPermission("owner", "reservation.nuke" as HotelPermission), false);
});

test("owner holds every permission", () => {
  for (const permission of Object.keys(PERMISSION_MATRIX) as HotelPermission[]) {
    assert.ok(hasPermission("owner", permission), `owner should hold ${permission}`);
  }
});

test("manager holds every permission (full operational + financial authority)", () => {
  for (const permission of Object.keys(PERMISSION_MATRIX) as HotelPermission[]) {
    assert.ok(hasPermission("manager", permission), `manager should hold ${permission}`);
  }
});

test("front office: operational reservations + rooms, normal folio/payment, draft invoices", () => {
  const allowed: HotelPermission[] = [
    "reservation.read", "reservation.create", "reservation.edit", "reservation.change_status",
    "reservation.check_in", "reservation.check_out", "reservation.cancel", "reservation.no_show",
    "room.assign", "room.unassign", "room.change", "room.update_housekeeping",
    "folio.read", "folio.add_charge", "payment.read", "payment.create",
    "invoice.read", "invoice.create_draft", "invoice.edit_draft",
    "view_profile.personal_manage",
  ];
  for (const p of allowed) assert.ok(hasPermission("front_office", p), `front_office should hold ${p}`);

  const denied: HotelPermission[] = [
    "reservation.hard_delete", "checkout.override_balance", "invoice.issue", "invoice.credit",
    "folio.lock", "folio.unlock", "payment.refund", "view_profile.hotel_manage",
  ];
  for (const p of denied) assert.ok(!hasPermission("front_office", p), `front_office must NOT hold ${p}`);
});

test("front office may check in but may not override checkout balance", () => {
  assert.ok(hasPermission("front_office", "reservation.check_in"));
  assert.ok(!hasPermission("front_office", "checkout.override_balance"));
});

test("accounting: full financial authority, no room ops, no reservation writes", () => {
  const allowed: HotelPermission[] = [
    "reservation.read", "folio.read", "folio.add_charge", "folio.lock", "folio.unlock",
    "payment.read", "payment.create", "payment.refund",
    "invoice.read", "invoice.create_draft", "invoice.edit_draft", "invoice.issue", "invoice.credit",
    "checkout.override_balance", "view_profile.personal_manage",
  ];
  for (const p of allowed) assert.ok(hasPermission("accounting", p), `accounting should hold ${p}`);

  const denied: HotelPermission[] = [
    "room.assign", "room.unassign", "room.change", "room.update_housekeeping",
    "reservation.create", "reservation.edit", "reservation.change_status",
    "reservation.check_in", "reservation.check_out", "reservation.cancel", "reservation.no_show",
    "reservation.hard_delete", "view_profile.hotel_manage",
  ];
  for (const p of denied) assert.ok(!hasPermission("accounting", p), `accounting must NOT hold ${p}`);
});

test("housekeeping: reservation read + housekeeping room-state only", () => {
  assert.ok(hasPermission("housekeeping", "reservation.read"));
  assert.ok(hasPermission("housekeeping", "room.update_housekeeping"));
  assert.ok(hasPermission("housekeeping", "view_profile.personal_manage"));

  const denied: HotelPermission[] = [
    "reservation.change_status", "reservation.check_in", "reservation.check_out",
    "reservation.cancel", "reservation.no_show", "reservation.hard_delete",
    "room.assign", "room.unassign", "room.change",
    "folio.read", "folio.add_charge", "folio.lock", "folio.unlock",
    "payment.read", "payment.create", "payment.refund",
    "invoice.read", "invoice.create_draft", "invoice.issue", "invoice.credit",
    "checkout.override_balance", "view_profile.hotel_manage",
  ];
  for (const p of denied) assert.ok(!hasPermission("housekeeping", p), `housekeeping must NOT hold ${p}`);
});

test("staff: lowest privilege — read + own personal view only", () => {
  const staffPerms = permissionsForRole("staff");
  assert.deepEqual(
    [...staffPerms].sort(),
    ["reservation.read", "view_profile.personal_manage"].sort(),
  );
});

test("hard delete is strictly owner/manager", () => {
  assert.deepEqual([...rolesWithPermission("reservation.hard_delete")], ["owner", "manager"]);
});

test("folio unlock is never granted to front_office (more sensitive than lock)", () => {
  assert.ok(!rolesWithPermission("folio.unlock").includes("front_office"));
});

test("checkout override matrix is exactly owner/manager/accounting", () => {
  assert.deepEqual([...rolesWithPermission("checkout.override_balance")], ["owner", "manager", "accounting"]);
});
