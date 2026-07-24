import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

// Review item 1: there must be exactly ONE canonical concept for refundable /
// board type / rate type on rate_plans. The rate engine, booking engine and the
// commercial resolver all read the same canonical columns — no duplicate
// commercial copies (refundable / default_board_type_id / default_rate_type_id).

test("rate administration writes the canonical rate_plans columns", async () => {
  const rates = await readFile("server/actions/rates.ts", "utf8");
  assert.match(rates, /is_refundable/);
  assert.match(rates, /board_type_id/);
  assert.match(rates, /rate_type_id/);
  // No duplicate commercial copies are written from the app.
  assert.doesNotMatch(rates, /\brefundable\b(?!_)/);
  assert.doesNotMatch(rates, /default_board_type_id/);
  assert.doesNotMatch(rates, /default_rate_type_id/);
});

test("the rate engine RatePlan type exposes the canonical is_refundable", async () => {
  const types = await readFile("lib/rate-engine/types.ts", "utf8");
  assert.match(types, /is_refundable:\s*boolean/);
});

test("the commercial rate-plan type reuses is_refundable, not a duplicate", async () => {
  const types = await readFile("lib/commercial-pricing/types.ts", "utf8");
  // The price code exposes the canonical refundable flag (rate_plans.is_refundable)…
  const planBlock = types.slice(types.indexOf("export type CommercialRatePlan"), types.indexOf("export type RatePlanAgencyLink"));
  assert.match(planBlock, /isRefundable\?/);
  // …and no standalone `refundable` field that could drift from the canonical one.
  assert.doesNotMatch(planBlock, /\brefundable\s*\??:/);
});

test("the commercial migration adds no duplicate rate_plans columns", async () => {
  const sql = await readFile("supabase/migrations/20260724120000_commercial_pricing_core.sql", "utf8");
  assert.doesNotMatch(sql, /add column if not exists refundable\b/);
  assert.doesNotMatch(sql, /add column if not exists default_board_type_id\b/);
  assert.doesNotMatch(sql, /add column if not exists default_rate_type_id\b/);
});
