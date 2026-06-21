import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_DEPARTMENTS,
  DEFAULT_POS_OUTLETS,
  DEFAULT_PRODUCTS,
  DEFAULT_RATE_TYPES,
  DEFAULT_REVENUE_CODES,
  DEFAULT_TAXES,
} from "../lib/defaults/master-data";

const taxKeys = new Set(DEFAULT_TAXES.map((t) => t.key));
const deptCodes = new Set(DEFAULT_DEPARTMENTS.map((d) => d.code));
const revCodes = new Set(DEFAULT_REVENUE_CODES.map((r) => r.code));

test("default codes are unique within each set", () => {
  assert.equal(deptCodes.size, DEFAULT_DEPARTMENTS.length);
  assert.equal(revCodes.size, DEFAULT_REVENUE_CODES.length);
  assert.equal(new Set(DEFAULT_TAXES.map((t) => t.key)).size, DEFAULT_TAXES.length);
  assert.equal(new Set(DEFAULT_PRODUCTS.map((p) => p.code)).size, DEFAULT_PRODUCTS.length);
});

test("every revenue code references an existing department and tax", () => {
  for (const rc of DEFAULT_REVENUE_CODES) {
    assert.ok(deptCodes.has(rc.departmentCode), `revenue code ${rc.code} → unknown department ${rc.departmentCode}`);
    assert.ok(taxKeys.has(rc.taxKey), `revenue code ${rc.code} → unknown tax ${rc.taxKey}`);
  }
});

test("every product references an existing department, revenue code and tax", () => {
  for (const p of DEFAULT_PRODUCTS) {
    assert.ok(deptCodes.has(p.departmentCode), `product ${p.code} → unknown department ${p.departmentCode}`);
    assert.ok(revCodes.has(p.revenueCode), `product ${p.code} → unknown revenue code ${p.revenueCode}`);
    assert.ok(taxKeys.has(p.taxKey), `product ${p.code} → unknown tax ${p.taxKey}`);
    assert.ok(p.price_gross_cents >= 0, `product ${p.code} has negative price`);
  }
});

test("every POS outlet references an existing department and revenue code", () => {
  for (const o of DEFAULT_POS_OUTLETS) {
    assert.ok(deptCodes.has(o.departmentCode), `outlet ${o.code} → unknown department ${o.departmentCode}`);
    assert.ok(revCodes.has(o.revenueCode), `outlet ${o.code} → unknown revenue code ${o.revenueCode}`);
  }
});

test("the standard 20% rate precedes the 0% rate so the 'other' fallback resolves to 20%", () => {
  const otherRates = DEFAULT_TAXES.filter((t) => t.kind === "other");
  assert.equal(otherRates[0]?.rate_percent, 20);
});

test("exactly one default rate type is marked as default", () => {
  assert.equal(DEFAULT_RATE_TYPES.filter((r) => r.is_default).length, 1);
});
