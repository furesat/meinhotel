import assert from "node:assert/strict";
import test from "node:test";
import { getBarCatalogEnrichment, getDemoProducts, getDemoStock, getDemoSupplies, getDemoUpsellNames } from "../lib/pos/bar-demo";

test("Bar POS demo and seeded catalog presentation localizes Turkish product names to German", () => {
  const products = getDemoProducts("de", "EUR");
  assert.ok(products.some((product) => product.name === "Rotwein im Glas"));
  assert.ok(products.some((product) => product.name === "Türkischer Kaffee"));
  assert.ok(products.some((product) => product.pairing === "Nussmischung"));

  const enrichment = getBarCatalogEnrichment("de");
  assert.equal(enrichment.get("Kadeh Şarap (Kırmızı)")?.name, "Rotwein im Glas");
  assert.equal(enrichment.get("Cheesecake (Frambuazlı)")?.name, "Cheesecake mit Himbeere");

  assert.deepEqual(getDemoUpsellNames("de"), ["Cheesecake mit Himbeere", "Nussmischung", "Premium-Bier"]);
  assert.ok(getDemoStock("de").some((row) => row.name === "Kaffeebohnen"));
  assert.ok(getDemoSupplies("de").some((row) => row.name === "Premium-Bier"));
});
