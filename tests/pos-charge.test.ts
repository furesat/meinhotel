import test from "node:test";
import assert from "node:assert/strict";
import { buildPosFolioEntries, type PosChargeProduct } from "../lib/pos/charge";

const products: PosChargeProduct[] = [
  { id: "p1", code: "BEER", name: "Beer", price_gross_cents: 600, department_id: "dep-bar", revenue_code_id: "rc-bar", tax_rate_percent: 20 },
  { id: "p2", code: "LATE", name: "Late checkout", unit_price_gross_cents: 3000, department_id: null, revenue_code_id: "rc-room", tax_rate_percent: 10 },
  { id: "p3", code: "FREE", name: "Compliment", price_gross_cents: 0, tax_rate_percent: 0 },
];

test("buildPosFolioEntries resolves price, tax and routing per line and totals", () => {
  const res = buildPosFolioEntries({
    reservationId: "res-1",
    hotelId: "hotel-1",
    products,
    items: [
      { productId: "p1", quantity: 3 },
      { productId: "p2", quantity: 1 },
    ],
    postingDate: "2026-06-21",
    externalRef: "CHK-99",
  });
  assert.equal(res.entries.length, 2);
  assert.equal(res.totalCents, 600 * 3 + 3000);
  const beer = res.entries[0];
  assert.equal(beer.amount_cents, 1800);
  assert.equal(beer.tax_rate_percent, 20);
  assert.equal(beer.department_id, "dep-bar");
  assert.equal(beer.revenue_code_id, "rc-bar");
  assert.equal(beer.source, "pos");
  assert.equal(beer.external_ref, "CHK-99");
  assert.equal(beer.entry_type, "charge");
  assert.equal(beer.reservation_id, "res-1");
});

test("buildPosFolioEntries skips zero-amount lines", () => {
  const res = buildPosFolioEntries({
    reservationId: "res-1",
    hotelId: "hotel-1",
    products,
    items: [{ productId: "p3", quantity: 2 }],
    postingDate: "2026-06-21",
  });
  assert.equal(res.entries.length, 0);
  assert.equal(res.totalCents, 0);
});

test("buildPosFolioEntries reports unknown products and excludes them", () => {
  const res = buildPosFolioEntries({
    reservationId: "res-1",
    hotelId: "hotel-1",
    products,
    items: [
      { productId: "p1", quantity: 1 },
      { productId: "ghost", quantity: 1 },
    ],
    postingDate: "2026-06-21",
  });
  assert.deepEqual(res.missingProductIds, ["ghost"]);
  assert.equal(res.entries.length, 1);
});

test("buildPosFolioEntries honours a custom source", () => {
  const res = buildPosFolioEntries({
    reservationId: "res-1",
    hotelId: "hotel-1",
    products,
    items: [{ productId: "p1", quantity: 1 }],
    postingDate: "2026-06-21",
    source: "channel",
  });
  assert.equal(res.entries[0].source, "channel");
});
