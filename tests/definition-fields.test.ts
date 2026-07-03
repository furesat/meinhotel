import test from "node:test";
import assert from "node:assert/strict";
import {
  departmentGroupSchema,
  departmentSchema,
  revenueCodeSchema,
} from "../lib/validations/settings";

const HOTEL = "11111111-1111-4111-8111-111111111111";
const GROUP = "22222222-2222-4222-8222-222222222222";
const REV = "33333333-3333-4333-8333-333333333333";

test("department group requires a name", () => {
  assert.ok(departmentGroupSchema.safeParse({ hotel_id: HOTEL, name: "food", is_active: "on" }).success);
  assert.equal(departmentGroupSchema.safeParse({ hotel_id: HOTEL, name: "" }).success, false);
});

test("department accepts Eptera fields, uppercases code, nulls blanks, coerces order and toggles", () => {
  const parsed = departmentSchema.safeParse({
    hotel_id: HOTEL,
    code: "01",
    name: "Room",
    type: "revenue",
    department_group_id: GROUP,
    default_revenue_code_id: REV,
    invoice_name: "",
    account_code: "100.20",
    pos_display_order: "3",
    mobile_pos_active: "on",
    cloud_printer: "on",
  });
  assert.ok(parsed.success, parsed.success ? "" : JSON.stringify(parsed.error.issues));
  assert.equal(parsed.data.department_group_id, GROUP);
  assert.equal(parsed.data.default_revenue_code_id, REV);
  assert.equal(parsed.data.invoice_name, null);
  assert.equal(parsed.data.account_code, "100.20");
  assert.equal(parsed.data.pos_display_order, 3);
  assert.equal(parsed.data.mobile_pos_active, true);
  assert.equal(parsed.data.cloud_printer, true);
  // absent toggles default to false; absent order/link → null
  assert.equal(parsed.data.digital_pos_active, false);
  assert.equal(parsed.data.spa_active, false);
});

test("department rejects a non-uuid group link", () => {
  assert.equal(departmentSchema.safeParse({ hotel_id: HOTEL, code: "01", name: "Room", type: "revenue", department_group_id: "food" }).success, false);
});

test("revenue code carries tax2/tax3, exemption and discount flag with bounds", () => {
  const ok = revenueCodeSchema.safeParse({
    hotel_id: HOTEL,
    code: "04",
    name: "Alcohol",
    kind: "beverage",
    default_price_cents: "0",
    tax2_percent: "",
    tax3_percent: "1",
    accommodation_tax: "on",
    discount_allowed: "on",
    tax_exemption_code: "EX1",
  });
  assert.ok(ok.success, ok.success ? "" : JSON.stringify(ok.error.issues));
  assert.equal(ok.data.tax2_percent, null);
  assert.equal(ok.data.tax3_percent, 1);
  assert.equal(ok.data.accommodation_tax, true);
  assert.equal(ok.data.discount_allowed, true);
  assert.equal(ok.data.tax_exemption_code, "EX1");
  // out-of-range tax percent is rejected
  assert.equal(revenueCodeSchema.safeParse({ hotel_id: HOTEL, code: "04", name: "Alcohol", kind: "beverage", default_price_cents: "0", tax2_percent: "150" }).success, false);
});
