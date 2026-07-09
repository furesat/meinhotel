import test from "node:test";
import assert from "node:assert/strict";
import {
  buildAriSnapshot,
  googleMealPlanCode,
  type AriRateRow,
} from "../lib/google-hotels/ari";

const roomType = { id: "rt1", name: "Deluxe", categoryIds: ["cat1"] };

const rooms = [
  { id: "r1", categoryId: "cat1" },
  { id: "r2", categoryId: "cat1" },
  { id: "r3", categoryId: "cat1", outOfOrder: true },
  { id: "r4", categoryId: "cat2" }, // other category — not this room type
];

function rate(date: string, extra: Partial<AriRateRow> = {}): AriRateRow {
  return {
    roomTypeId: "rt1",
    ratePlanId: "rp1",
    date,
    priceCents: 16000,
    currency: "EUR",
    priority: 10,
    ...extra,
  };
}

test("availability subtracts overlapping open reservations and OOO rooms", () => {
  const snapshot = buildAriSnapshot({
    roomType,
    ratePlanId: "rp1",
    start: "2026-08-01",
    endExclusive: "2026-08-04",
    rooms,
    reservations: [
      { roomCategoryId: "cat1", checkIn: "2026-08-01", checkOut: "2026-08-03", status: "confirmed" },
      { roomCategoryId: "cat1", checkIn: "2026-08-02", checkOut: "2026-08-05", status: "checked_in" },
      { roomCategoryId: "cat1", checkIn: "2026-08-01", checkOut: "2026-08-04", status: "cancelled" }, // ignored
      { roomCategoryId: "cat2", checkIn: "2026-08-01", checkOut: "2026-08-04", status: "confirmed" }, // other category
    ],
    rateRows: [rate("2026-08-01"), rate("2026-08-02"), rate("2026-08-03")],
  });
  // 2 physical in-service rooms (r3 is OOO, r4 other category).
  assert.deepEqual(
    snapshot.days.map((d) => [d.date, d.available]),
    [
      ["2026-08-01", 1], // one confirmed overnight
      ["2026-08-02", 0], // both reservations occupy the night
      ["2026-08-03", 1], // first checked out on the 3rd
    ],
  );
});

test("dates without a rate row are emitted as stop-sell with no price", () => {
  const snapshot = buildAriSnapshot({
    roomType,
    ratePlanId: "rp1",
    start: "2026-08-01",
    endExclusive: "2026-08-03",
    rooms,
    reservations: [],
    rateRows: [rate("2026-08-01")],
  });
  assert.equal(snapshot.days[0].stopSell, false);
  assert.equal(snapshot.days[0].priceCents, 16000);
  assert.equal(snapshot.days[1].stopSell, true);
  assert.equal(snapshot.days[1].priceCents, null);
});

test("restrictions and the highest-priority rate win per date", () => {
  const snapshot = buildAriSnapshot({
    roomType,
    ratePlanId: "rp1",
    start: "2026-08-01",
    endExclusive: "2026-08-02",
    rooms,
    reservations: [],
    rateRows: [
      rate("2026-08-01", { priceCents: 20000, priority: 20, minStay: 2, closedToArrival: true }),
      rate("2026-08-01", { priceCents: 16000, priority: 10 }),
    ],
  });
  const day = snapshot.days[0];
  assert.equal(day.priceCents, 20000);
  assert.equal(day.minStay, 2);
  assert.equal(day.closedToArrival, true);
  assert.equal(day.closedToDeparture, false);
});

test("availability never goes negative", () => {
  const snapshot = buildAriSnapshot({
    roomType,
    ratePlanId: "rp1",
    start: "2026-08-01",
    endExclusive: "2026-08-02",
    rooms: [{ id: "r1", categoryId: "cat1" }],
    reservations: [
      { roomCategoryId: "cat1", checkIn: "2026-08-01", checkOut: "2026-08-02", status: "confirmed" },
      { roomCategoryId: "cat1", checkIn: "2026-08-01", checkOut: "2026-08-02", status: "confirmed" },
    ],
    rateRows: [rate("2026-08-01")],
  });
  assert.equal(snapshot.days[0].available, 0);
});

test("googleMealPlanCode normalizes board codes to OTA values", () => {
  assert.equal(googleMealPlanCode("BB"), "BB");
  assert.equal(googleMealPlanCode("hb"), "HB");
  assert.equal(googleMealPlanCode("Ultra"), "AI");
  assert.equal(googleMealPlanCode("HALFBOARD"), "HB");
  assert.equal(googleMealPlanCode(""), "RO");
  assert.equal(googleMealPlanCode(undefined), "RO");
  assert.equal(googleMealPlanCode("whatever"), "RO");
});
