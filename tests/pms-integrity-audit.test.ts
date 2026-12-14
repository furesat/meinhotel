import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { collectPaymentPages } from "../lib/payments/daily-summary";
import { methodSummary } from "../lib/payments/balances";
import { getBarPosStrings } from "../lib/pos/bar-i18n";

test("daily payment totals include more than 100 and more than one database page", async () => {
  const rows = Array.from({ length: 1201 }, (_, index) => ({
    type: index === 1200 ? "refund" as const : "charge" as const,
    method: "card",
    amount_cents: 100,
  }));
  const offsets: number[] = [];
  const all = await collectPaymentPages(async (from, to) => {
    offsets.push(from);
    return rows.slice(from, to + 1);
  });
  assert.equal(all.length, 1201);
  assert.deepEqual(offsets, [0, 500, 1000]);
  assert.equal(methodSummary(all).card, 119900);
});

test("a failed page does not produce a partial financial total", async () => {
  await assert.rejects(collectPaymentPages(async (from) => {
    if (from > 0) throw new Error("database unavailable");
    return [{ type: "charge", method: "cash", amount_cents: 100 }];
  }, 1), /database unavailable/);
});

test("zero-sales POS reports never replace actual financial data with samples", () => {
  const source = readFileSync("components/pos/bar/reports-screen.tsx", "utf8");
  assert.match(source, /const dayTotal = data\.daily\.totalCents/);
  assert.match(source, /const checkCount = data\.daily\.settledCount/);
  assert.doesNotMatch(source, /DEMO_HOURLY|DEMO_TOP/);
});

test("unverified allergens and stock are never presented as safe or available", () => {
  const source = readFileSync("components/pos/bar/product-detail-screen.tsx", "utf8");
  assert.match(source, /product\.allergens\?\.trim\(\) \|\| s\.product\.unverified/);
  assert.doesNotMatch(source, /s\.product\.inStock|s\.product\.none/);
  const page = readFileSync("app/(pos)/bar-pos/page.tsx", "utf8");
  assert.doesNotMatch(page, /allergens: extra\?\.allergens/);
  for (const language of ["de", "en", "tr"] as const) {
    assert.ok(getBarPosStrings(language).product.unverified);
  }
});
