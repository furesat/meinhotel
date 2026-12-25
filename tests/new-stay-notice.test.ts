import test from "node:test";
import assert from "node:assert/strict";
import { pricingCoversStay, stayPriceNotice } from "../lib/reservation-pricing/new-stay-notice";

test("a priced stay stays quiet, an unpriced one tells the desk", () => {
  assert.equal(stayPriceNotice("priced", "de"), null);
  assert.match(stayPriceNotice("unpriced", "de") ?? "", /noch ohne Preis/);
  assert.match(stayPriceNotice("unpriced", "tr", "Çocuk yaşı eksik") ?? "", /\(Çocuk yaşı eksik\)$/);
});

test("the price covers the stay only when every night matches", () => {
  assert.equal(pricingCoversStay(["2026-12-31", "2027-01-01"], "2026-12-31", "2027-01-02"), true);
  assert.equal(pricingCoversStay(["2026-12-31"], "2026-12-31", "2027-01-02"), false);
  assert.equal(pricingCoversStay(["2026-12-31", "2027-01-01"], "2026-12-31", "2027-01-01"), false);
});
