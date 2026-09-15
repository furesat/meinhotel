import test from "node:test";
import assert from "node:assert/strict";
import { extraLineTotal, extraPriceMultiplier, priceExtras, toWebsiteExtra } from "../lib/website/extras";

const CTX = { nights: 3, adults: 2, children: 1, rooms: 2 };

const breakfast = toWebsiteExtra(
  { id: "e1", code: "BRK", name: { de: "Frühstück", en: "Breakfast" }, pricing_mode: "per_person_night", price_cents: 1500, max_quantity: 1 },
  "en",
  { defaultLocale: "de" },
);
const parking = toWebsiteExtra({ id: "e2", code: "PRK", name: { de: "Parkplatz" }, pricing_mode: "per_night", price_cents: 1000, max_quantity: 3 }, "en", {
  defaultLocale: "de",
});
const transfer = toWebsiteExtra({ id: "e3", code: "TRF", name: "Transfer", price_cents: 4500, max_quantity: 4 }, "en", { defaultLocale: "de" });

test("a row maps to the view model with sane defaults and localized labels", () => {
  assert.equal(breakfast.name, "Breakfast");
  assert.equal(parking.name, "Parkplatz"); // falls back to the tenant default locale
  assert.equal(transfer.pricingMode, "per_stay"); // unknown/missing mode is the safe default
  assert.equal(transfer.maxQuantity, 4);
  assert.equal(toWebsiteExtra({ id: "x", code: "X", price_cents: -5, max_quantity: 0 }, "de", {}).priceCents, 0);
});

test("each pricing mode multiplies the unit price exactly once", () => {
  assert.equal(extraPriceMultiplier("per_stay", CTX), 1);
  assert.equal(extraPriceMultiplier("per_night", CTX), 3);
  assert.equal(extraPriceMultiplier("per_person", CTX), 3);
  assert.equal(extraPriceMultiplier("per_person_night", CTX), 9);
  assert.equal(extraPriceMultiplier("per_room", CTX), 2);
  assert.equal(extraPriceMultiplier("per_room_night", CTX), 6);
  assert.equal(extraLineTotal(breakfast, 1, CTX), 1500 * 9);
  // A quantity above the hotel's maximum is clamped, never charged.
  assert.equal(extraLineTotal(parking, 99, CTX), 1000 * 3 * 3);
});

test("only configured extras are priced, in the hotel's order", () => {
  const { lines, totalCents } = priceExtras(
    [
      { extraId: "e3", quantity: 2 },
      { extraId: "e1", quantity: 1 },
      { extraId: "unknown", quantity: 5 },
      { extraId: "e2", quantity: 0 },
    ],
    [breakfast, parking, transfer],
    CTX,
  );
  assert.deepEqual(lines.map((line) => line.code), ["BRK", "TRF"]);
  assert.equal(lines[1].totalCents, 4500 * 2);
  assert.equal(totalCents, 1500 * 9 + 4500 * 2);
});
