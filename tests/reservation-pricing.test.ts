import test from "node:test";
import assert from "node:assert/strict";
import { buildReservationNightSnapshots, distributeTotalCents, applyFixedDiscount, applyPercentageDiscount, makeFreeNight } from "../lib/reservation-pricing/calculate";

test("automatic reservation price snapshot keeps nightly rate-engine amounts", () => {
  const nights = buildReservationNightSnapshots({ checkIn: "2026-08-01", checkOut: "2026-08-03", mode: "automatic", automaticNights: [{ date: "2026-08-01", baseCents: 10000, taxCents: 1000 }, { date: "2026-08-02", baseCents: 20000, taxCents: 2000 }] });
  assert.deepEqual(nights.map((n) => n.finalCents), [11000, 22000]);
  assert.equal(nights[0].source, "rate_engine");
});

test("manual nightly price applies one amount to every night", () => {
  const nights = buildReservationNightSnapshots({ checkIn: "2026-08-01", checkOut: "2026-08-04", mode: "manual_nightly", manualNightlyCents: 15000 });
  assert.deepEqual(nights.map((n) => n.finalCents), [15000, 15000, 15000]);
  assert.ok(nights.every((n) => n.source === "manual_nightly"));
});

test("manual total price preserves automatic nightly proportions", () => {
  const nights = buildReservationNightSnapshots({ checkIn: "2026-08-01", checkOut: "2026-08-03", mode: "manual_total", manualTotalCents: 30000, automaticNights: [{ date: "2026-08-01", baseCents: 10000 }, { date: "2026-08-02", baseCents: 20000 }] });
  assert.deepEqual(nights.map((n) => n.finalCents), [10000, 20000]);
});

test("manual total distribution rounds exactly across multiple nights", () => {
  const values = distributeTotalCents(10000, ["2026-08-01", "2026-08-02", "2026-08-03"]);
  assert.equal(values.reduce((sum, value) => sum + value, 0), 10000);
  assert.deepEqual(values, [3334, 3333, 3333]);
});

test("editing a single night can be represented as an override", () => {
  const [first, second] = buildReservationNightSnapshots({ checkIn: "2026-08-01", checkOut: "2026-08-03", mode: "manual_nightly", manualNightlyCents: 12000 });
  const edited = [{ ...first, source: "manual_night_override" as const, manualBaseCents: 18000, finalCents: 18000 }, second];
  assert.deepEqual(edited.map((n) => n.finalCents), [18000, 12000]);
});

test("percentage discount lowers selected nights", () => {
  const nights = buildReservationNightSnapshots({ checkIn: "2026-08-01", checkOut: "2026-08-03", mode: "manual_nightly", manualNightlyCents: 10000 });
  assert.deepEqual(applyPercentageDiscount(nights, 10).map((n) => n.finalCents), [9000, 9000]);
});

test("fixed discount is distributed and preserves exact total", () => {
  const nights = buildReservationNightSnapshots({ checkIn: "2026-08-01", checkOut: "2026-08-04", mode: "manual_nightly", manualNightlyCents: 10000 });
  const discounted = applyFixedDiscount(nights, 10000);
  assert.equal(discounted.reduce((sum, n) => sum + n.discountCents, 0), 10000);
  assert.equal(discounted.reduce((sum, n) => sum + n.finalCents, 0), 20000);
});

test("free-night discount zeroes the selected night", () => {
  const nights = buildReservationNightSnapshots({ checkIn: "2026-08-01", checkOut: "2026-08-03", mode: "manual_nightly", manualNightlyCents: 10000 });
  assert.deepEqual(makeFreeNight(nights, "2026-08-02").map((n) => n.finalCents), [10000, 0]);
});

test("reservation pricing migration defines tenant constraints and posting RPC", async () => {
  const sql = await import("node:fs/promises").then((fs) => fs.readFile("supabase/migrations/202607230001_reservation_pricing_snapshot.sql", "utf8"));
  for (const token of ["reservation_pricing", "reservation_night_prices", "reservation_pricing_audit", "enable row level security", "reservation_pricing_one_active_per_reservation", "reservation_night_prices_one_per_stay_date", "post_reservation_accommodation_night", "is_hotel_member", "folio_entries"]) assert.match(sql, new RegExp(token));
});

