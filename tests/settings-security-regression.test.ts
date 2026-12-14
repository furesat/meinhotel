import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { hasPermission } from "../lib/auth/permissions";

test("hotel settings and guest lifecycle permissions remain management/desk scoped", () => {
  for (const role of ["owner", "manager"]) assert.equal(hasPermission(role, "view_profile.hotel_manage"), true);
  for (const role of ["staff", "housekeeping", "front_office", "accounting", "unknown"]) assert.equal(hasPermission(role, "view_profile.hotel_manage"), false);
  assert.equal(hasPermission("front_office", "reservation.edit"), true);
  assert.equal(hasPermission("front_office", "reservation.hard_delete"), false);
});
test("currency default change uses a single tenant-scoped RPC", () => {
  const action = readFileSync("server/actions/master-data.ts", "utf8");
  const migration = readFileSync("supabase/migrations/20261214212000_currency_manager_authorization.sql", "utf8");
  assert.match(action, /rpc\("set_default_hotel_currency"/);
  assert.match(migration, /security invoker/i);
  assert.match(migration, /pg_advisory_xact_lock/);
  assert.match(migration, /hotel_id = p_hotel_id and id = p_currency_id for update/);
});
