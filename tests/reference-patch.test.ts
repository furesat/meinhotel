import test from "node:test";
import assert from "node:assert/strict";
import { pickSubmittedColumns, planUpdate } from "../lib/reference-management/patch";
import {
  agencySchema,
  departmentSchema,
  revenueCodeSchema,
  cancellationRuleSchema,
} from "../lib/validations/settings";

// The data-loss fix (#1): a contextual UPDATE writes ONLY the columns the editor
// submitted; every omitted column keeps its stored value. We derive the real
// editable column set from the canonical zod schema (minus hotel_id) so the test
// tracks the true shape, not a hand-copied list.

function editableFromSchema(schema: unknown): string[] {
  const shape = (schema as { shape: Record<string, unknown> }).shape;
  return Object.keys(shape).filter((column) => column !== "hotel_id");
}

test("agency: changing only the name preserves every omitted field", () => {
  const columns = editableFromSchema(agencySchema);
  const existing = {
    code: "ACME",
    name: "Acme Old",
    type: "agency",
    contact_person: "Jane",
    email: "jane@acme.example",
    phone: "+43 1 234",
    address: "123 Kärntner Straße",
    tax_id: "ATU12345678",
    commission_percent: 12,
    default_rate_type_id: "rt-1111",
    default_payment_terms: "net30",
    is_active: true,
    notes: "VIP partner",
  };
  const { merged, writeColumns } = planUpdate(columns, existing, { name: "Acme New" });

  assert.deepEqual(writeColumns, ["name"], "only the submitted column is written");
  assert.equal(merged.name, "Acme New");
  // Every omitted field is preserved from the existing row — none defaulted away.
  for (const field of [
    "address",
    "tax_id",
    "default_rate_type_id",
    "default_payment_terms",
    "contact_person",
    "email",
    "phone",
    "commission_percent",
    "notes",
    "type",
    "code",
    "is_active",
  ] as const) {
    assert.equal(merged[field], (existing as Record<string, unknown>)[field], `${field} preserved`);
  }
});

test("department: editing name+type preserves POS flags and group refs", () => {
  const columns = editableFromSchema(departmentSchema);
  const existing = {
    code: "SPA", name: "Spa Old", type: "revenue",
    default_revenue_code_id: "rc-1", department_group_id: "dg-1",
    invoice_name: "Spa Invoice", account_code: "4400", extra_code: "X",
    pos_display_order: 5, mobile_pos_active: true, digital_pos_active: true,
    printer_service: true, spa_active: true, is_active: true,
  };
  const { merged, writeColumns } = planUpdate(columns, existing, { name: "Spa New", type: "revenue" });
  assert.deepEqual(writeColumns.sort(), ["name", "type"]);
  assert.equal(merged.department_group_id, "dg-1");
  assert.equal(merged.default_revenue_code_id, "rc-1");
  assert.equal(merged.mobile_pos_active, true);
  assert.equal(merged.spa_active, true);
  assert.equal(merged.invoice_name, "Spa Invoice");
});

test("revenue code: editing name preserves department, tax rate and folio flags", () => {
  const columns = editableFromSchema(revenueCodeSchema);
  const existing = {
    code: "RC1", name: "Old", department_id: "dep-1", kind: "food",
    tax_rate_id: "tax-1", default_price_cents: 1500, posts_to_folio: true,
    accommodation_tax: true, is_active: true,
  };
  const { merged, writeColumns } = planUpdate(columns, existing, { name: "New" });
  assert.deepEqual(writeColumns, ["name"]);
  assert.equal(merged.department_id, "dep-1");
  assert.equal(merged.tax_rate_id, "tax-1");
  assert.equal(merged.default_price_cents, 1500);
  assert.equal(merged.posts_to_folio, true);
});

test("cancellation rule: editing name preserves penalty configuration", () => {
  const columns = editableFromSchema(cancellationRuleSchema);
  const existing = {
    code: "CXL1", name: "Old", days_before_arrival: 7, penalty_type: "percentage",
    penalty_value: 50, option_days: 3, description: "Half penalty inside 7 days", is_active: true,
  };
  const { merged, writeColumns } = planUpdate(columns, existing, { name: "New" });
  assert.deepEqual(writeColumns, ["name"]);
  assert.equal(merged.penalty_type, "percentage");
  assert.equal(merged.penalty_value, 50);
  assert.equal(merged.days_before_arrival, 7);
  assert.equal(merged.option_days, 3);
});

test("a false checkbox is a submitted value, not an omission", () => {
  const columns = ["code", "name", "is_active"];
  const { merged, writeColumns } = planUpdate(columns, { code: "A", name: "N", is_active: true }, { is_active: false });
  assert.deepEqual(writeColumns, ["is_active"]);
  assert.equal(merged.is_active, false, "explicit false is written");
  assert.equal(merged.name, "N", "omitted name preserved");
});

test("unknown / protected columns from the client are ignored", () => {
  const columns = ["code", "name", "is_active"];
  const submitted = pickSubmittedColumns(columns, { name: "N", hotel_id: "evil", id: "evil", secret: "x" });
  assert.deepEqual(Object.keys(submitted), ["name"], "only known editable columns survive");
  const { writeColumns } = planUpdate(columns, { code: "A", name: "old", is_active: true }, { name: "N", hotel_id: "evil" });
  assert.ok(!writeColumns.includes("hotel_id"), "hotel_id is never written from the client");
});
