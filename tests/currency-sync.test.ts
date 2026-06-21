import test from "node:test";
import assert from "node:assert/strict";
import { buildCurrencyRateUpdates, type CurrencyRow } from "../lib/currencies/sync";
import { DEFAULT_CURRENCIES, DEFAULT_PAYMENT_METHODS } from "../lib/defaults/master-data";

const currencies: CurrencyRow[] = [
  { id: "eur", code: "EUR", auto_update: true, is_default: true },
  { id: "usd", code: "USD", auto_update: true, is_default: false },
  { id: "gbp", code: "GBP", auto_update: false, is_default: false },
  { id: "try", code: "TRY", auto_update: true, is_default: false },
];

test("buildCurrencyRateUpdates pins the primary to 1 and applies known rates", () => {
  const updates = buildCurrencyRateUpdates(currencies, { USD: 1.08, TRY: 35.2, GBP: 0.85 }, "EUR");
  const map = new Map(updates.map((u) => [u.id, u.exchange_rate]));
  assert.equal(map.get("eur"), 1);
  assert.equal(map.get("usd"), 1.08);
  assert.equal(map.get("try"), 35.2);
  // GBP has auto_update=false → skipped even though a rate exists
  assert.equal(map.has("gbp"), false);
});

test("buildCurrencyRateUpdates skips missing or invalid rates", () => {
  const updates = buildCurrencyRateUpdates(currencies, { USD: 0, TRY: Number.NaN }, "EUR");
  // only the primary pin remains; 0 and NaN are rejected
  assert.deepEqual(updates, [{ id: "eur", exchange_rate: 1 }]);
});

test("default currencies include EUR as a candidate default and unique codes", () => {
  assert.ok(DEFAULT_CURRENCIES.some((c) => c.code === "EUR"));
  assert.equal(new Set(DEFAULT_CURRENCIES.map((c) => c.code)).size, DEFAULT_CURRENCIES.length);
});

test("default payment methods map to valid payment kinds and have unique codes", () => {
  const valid = new Set(["cash", "card", "bank_transfer", "online"]);
  for (const m of DEFAULT_PAYMENT_METHODS) assert.ok(valid.has(m.kind), `${m.code} has invalid kind ${m.kind}`);
  assert.equal(new Set(DEFAULT_PAYMENT_METHODS.map((m) => m.code)).size, DEFAULT_PAYMENT_METHODS.length);
});
