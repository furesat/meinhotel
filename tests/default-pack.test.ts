import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { AUSTRIA_DEFAULTS, DEFAULT_PRODUCTS, DEFAULT_REVENUE_CODES, DEFAULT_TAXES } from "../lib/defaults/master-data";
import { defaultNameAliases, defaultsLanguage, localizeDefaults } from "../lib/defaults/localize";
import { getBarCatalogEnrichment, getDemoProducts } from "../lib/pos/bar-demo";
import { barListPriceCents } from "../lib/pos/bar-prices";

const TURKISH_LETTERS = /[şğıİŞĞ]/;

test("an Austrian hotel starts with German names and believable euro prices", () => {
  assert.equal(defaultsLanguage("at"), "de");
  assert.equal(defaultsLanguage(null), "de");
  assert.equal(defaultsLanguage("TR"), "tr");
  assert.equal(defaultsLanguage("IT"), "en");
  const pack = localizeDefaults(AUSTRIA_DEFAULTS, "de");
  for (const product of pack.products) {
    assert.doesNotMatch(product.name, TURKISH_LETTERS, product.code);
    assert.ok(product.price_gross_cents <= 6_000, `${product.code} starts at ${product.price_gross_cents / 100} EUR`);
  }
  assert.equal(pack.products.find((p) => p.code === "BAR_APEROL_SPRITZ")?.price_gross_cents, 950);
  assert.equal(pack.boardTypes.find((b) => b.code === "BB")?.name, "Übernachtung mit Frühstück");
  // Segments keep pointing at their (renamed) group; names stay unique where they are the key.
  const groups = new Set(pack.segmentGroups.map((g) => g.name));
  for (const segment of pack.segments) assert.ok(groups.has(segment.groupName), segment.code);
  assert.equal(new Set(pack.ageBands.map((b) => b.name)).size, pack.ageBands.length);
});

test("every default name has a German and Turkish spelling or is language neutral", () => {
  const neutral = new Set(["Restaurant", "Bar", "Transfer", "POS", "Aperol Spritz", "Negroni", "Mojito", "Margarita", "Whiskey Sour", "Espresso Martini", "Espresso", "Cappuccino", "Caffè Latte", "Tiramisu", "Club Sandwich", "Cocktail", "Sauna", "All Inclusive", "Visa", "Mastercard", "Amex", "Website"]);
  const { products, departments, revenueCodes, boardTypes, rateTypes, ratePlans, roomTypes, ageBands, paymentMethods, markets, segmentGroups, segments, sourceCodes, reasons, cancellationRules } = AUSTRIA_DEFAULTS;
  for (const { name } of [products, departments, revenueCodes, boardTypes, rateTypes, ratePlans, roomTypes, ageBands, paymentMethods, markets, segmentGroups, segments, sourceCodes, reasons, cancellationRules].flat()) {
    assert.ok(neutral.has(name) || defaultNameAliases(name).length > 1, `no translation for "${name}"`);
  }
});

test("reloading the defaults recognises rows stored in another language", () => {
  assert.ok(defaultNameAliases("Kind").includes("Child"));
  assert.ok(defaultNameAliases("Child").includes("Kind"));
  assert.deepEqual(defaultNameAliases("Seehaus"), ["Seehaus"]);
});

test("food served in the restaurant is taxed at 10 %, drinks at 20 %", () => {
  const rate = (key: string) => DEFAULT_TAXES.find((t) => t.key === key)!;
  assert.deepEqual(DEFAULT_TAXES.filter((t) => t.kind === "food").map((t) => t.rate_percent), [10]);
  for (const row of [...DEFAULT_REVENUE_CODES, ...DEFAULT_PRODUCTS]) {
    const code = "revenueCode" in row ? row.revenueCode : row.code;
    if (code === "RESTAURANT" || code === "BREAKFAST") assert.equal(rate(row.taxKey).rate_percent, 10, row.code);
    if (code === "BAR") assert.equal(rate(row.taxKey).rate_percent, 20, row.code);
  }
});

test("the correction migration uses exactly the prices of the default pack", () => {
  const sql = readFileSync("supabase/migrations/20261224120000_austrian_default_pack_corrections.sql", "utf8");
  const rows = [...sql.matchAll(/\('(BAR_\w+)', (\d+), (\d+)\)/g)];
  const menu = DEFAULT_PRODUCTS.filter((p) => p.code.startsWith("BAR_"));
  assert.equal(rows.length, menu.length);
  for (const [, code, , euro] of rows) assert.equal(menu.find((p) => p.code === code)?.price_gross_cents, Number(euro), code);
  assert.match(sql, /h\.currency = 'EUR'/);
});

test("bar presentation data is found under every stored language", () => {
  const map = getBarCatalogEnrichment("de");
  assert.equal(map.get("Rotwein im Glas")?.name, "Rotwein im Glas");
  assert.equal(map.get("Kadeh Şarap (Kırmızı)")?.name, "Rotwein im Glas");
  assert.equal(barListPriceCents(38_000, "EUR"), 950);
  assert.equal(barListPriceCents(38_000, "TRY"), 38_000);
  assert.ok(getDemoProducts("de", "EUR").every((p) => p.priceCents <= 2_000));
});
