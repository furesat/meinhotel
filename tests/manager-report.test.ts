import test from "node:test";
import assert from "node:assert/strict";
import { buildForecast, summarizeForecast, summarizePeriod } from "../lib/reports/manager";

const day = (occupiedRooms: number, sellableRooms: number, roomRevenueCents: number, extra: Partial<{ arrivals: number; departures: number; noShows: number; guestsInHouse: number }> = {}) => ({
  occupiedRooms,
  sellableRooms,
  roomRevenueCents,
  arrivals: 0,
  departures: 0,
  noShows: 0,
  guestsInHouse: 0,
  ...extra,
});

test("period KPIs are ratios of totals, not averages of daily ratios", () => {
  const summary = summarizePeriod([day(10, 10, 100_000, { arrivals: 3, noShows: 1, guestsInHouse: 20 }), day(1, 10, 20_000, { departures: 2, guestsInHouse: 2 })]);
  assert.equal(summary.days, 2);
  assert.equal(summary.roomNights, 11);
  assert.equal(summary.sellableNights, 20);
  assert.equal(summary.roomRevenueCents, 120_000);
  assert.equal(summary.occupancyPct, 55);
  // ADR = 120000 / 11 rooms sold (the average of 10000 and 20000 would be wrong).
  assert.equal(summary.adrCents, 10_909);
  assert.equal(summary.revparCents, 6_000);
  assert.equal(summary.arrivals, 3);
  assert.equal(summary.departures, 2);
  assert.equal(summary.noShows, 1);
  assert.equal(summary.guestNights, 22);
});

test("an empty period never divides by zero", () => {
  const summary = summarizePeriod([]);
  assert.equal(summary.occupancyPct, 0);
  assert.equal(summary.adrCents, 0);
  assert.equal(summary.revparCents, 0);
});

test("forecast counts on-the-books stays per night, with arrivals, departures and priced revenue", () => {
  const rows = buildForecast({
    start: "2026-09-24",
    days: 3,
    sellableRooms: 4,
    currency: "EUR",
    reservations: [
      { id: "a", status: "checked_in", check_in: "2026-09-22", check_out: "2026-09-25", adults: 2, children: 1 },
      { id: "b", status: "confirmed", check_in: "2026-09-24", check_out: "2026-09-26", adults: 2 },
      { id: "c", status: "cancelled", check_in: "2026-09-24", check_out: "2026-09-26", adults: 2 },
      { id: "d", status: "inquiry", check_in: "2026-09-25", check_out: "2026-09-26", adults: 1 },
    ],
    nightPrices: [
      { reservation_id: "a", stay_date: "2026-09-24", final_cents: 10_000, currency: "EUR" },
      { reservation_id: "b", stay_date: "2026-09-24", final_cents: 14_000, currency: "EUR" },
      { reservation_id: "b", stay_date: "2026-09-25", final_cents: 9_000, currency: "USD" },
    ],
  });
  assert.deepEqual(rows.map((r) => r.date), ["2026-09-24", "2026-09-25", "2026-09-26"]);
  assert.deepEqual(rows[0], {
    date: "2026-09-24",
    roomsSold: 2,
    sellableRooms: 4,
    occupancyPct: 50,
    arrivals: 1,
    departures: 0,
    guests: 5,
    roomRevenueCents: 24_000,
    adrCents: 12_000,
    unpricedStays: 0,
  });
  // Night 25: only b stays; its price is in another currency → excluded from revenue.
  assert.equal(rows[1].roomsSold, 1);
  assert.equal(rows[1].departures, 1);
  assert.equal(rows[1].roomRevenueCents, 0);
  assert.equal(rows[1].unpricedStays, 0);
  assert.equal(rows[2].roomsSold, 0);
  assert.equal(rows[2].departures, 1);

  const total = summarizeForecast(rows);
  assert.equal(total.roomNights, 3);
  assert.equal(total.sellableNights, 12);
  assert.equal(total.occupancyPct, 25);
});

test("stays without an agreed night price are flagged as unpriced", () => {
  const [row] = buildForecast({
    start: "2026-09-24",
    days: 1,
    sellableRooms: 2,
    currency: "EUR",
    reservations: [{ id: "x", status: "confirmed", check_in: "2026-09-24", check_out: "2026-09-25" }],
    nightPrices: [],
  });
  assert.equal(row.unpricedStays, 1);
  assert.equal(row.roomRevenueCents, 0);
});
