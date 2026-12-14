import test from "node:test";
import assert from "node:assert/strict";
import { hasCompleteRows, exactOpenBalance } from "../lib/finance/complete-read";
test("financial reads distinguish empty verified results from unknown and truncated results", () => {
  assert.equal(hasCompleteRows({ data: [], count: 0 }), true);
  assert.equal(hasCompleteRows({ data: [1], count: 2 }), false);
  assert.equal(hasCompleteRows({ data: [], count: null }), false);
  assert.equal(hasCompleteRows({ data: [], count: 0, error: { message: "failed" } }), false);
  assert.equal(hasCompleteRows({ data: null, count: 0 }), false);
});
test("legal folio balances require an explicit integer amount, including zero", () => {
  for (const data of [null, {}, { open_cents: null }, { open_cents: "0" }, { open_cents: NaN }, { open_cents: 0.1 }]) assert.equal(exactOpenBalance(data), null);
  assert.equal(exactOpenBalance({ open_cents: 0 }), 0);
  assert.equal(exactOpenBalance({ open_cents: -123 }), -123);
});
