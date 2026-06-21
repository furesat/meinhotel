import test from "node:test";
import assert from "node:assert/strict";
import { resolveStayAccommodation } from "../lib/rate-engine/resolveStayAccommodation";
import type { PromotionRule, RateCalendarRow, RatePlan, RoomType, TaxRule } from "../lib/rate-engine/types";

const roomType: RoomType = {
  id: "rt-1",
  hotel_id: "hotel-1",
  name: "Double",
  standard_occupancy: 2,
  max_adults: 3,
  max_children: 2,
  max_total: 4,
  max_infants: 1,
  allows_extra_bed: true,
  extra_bed_price_cents: 2000,
  active: true,
};

const ratePlan: RatePlan = {
  id: "rp-1",
  hotel_id: "hotel-1",
  name: "Flex",
  code: "FLEX",
  meal_plan: "RO",
  pricing_model: "PER_ROOM",
  is_refundable: true,
  active: true,
};

function rate(date: string, base: number, priority = 10): RateCalendarRow {
  return { id: `rc-${date}-${priority}`, date, base_price_cents: base, currency: "EUR", min_stay: null, max_stay: null, closed_to_arrival: false, closed_to_departure: false, stop_sell: false, priority };
}

test("resolveStayAccommodation prices each night from the rate calendar", () => {
  const result = resolveStayAccommodation({
    roomType,
    ratePlan,
    rateCalendar: [rate("2026-06-20", 10000), rate("2026-06-21", 12000)],
    input: { checkIn: "2026-06-20", checkOut: "2026-06-22", adults: 2 },
  });
  assert.ok(result);
  assert.equal(result!.nights.length, 2);
  assert.equal(result!.nights[0].grossCents, 10000);
  assert.equal(result!.nights[1].grossCents, 12000);
  assert.equal(result!.totalCents, 22000);
});

test("resolveStayAccommodation adds extra-bed price for adults above standard occupancy", () => {
  const result = resolveStayAccommodation({
    roomType,
    ratePlan,
    rateCalendar: [rate("2026-06-20", 10000)],
    input: { checkIn: "2026-06-20", checkOut: "2026-06-21", adults: 3 },
  });
  assert.ok(result);
  // base 10000 + one extra adult at 2000
  assert.equal(result!.nights[0].grossCents, 12000);
});

test("resolveStayAccommodation honors rate priority (highest wins)", () => {
  const result = resolveStayAccommodation({
    roomType,
    ratePlan,
    rateCalendar: [rate("2026-06-20", 10000, 10), rate("2026-06-20", 8000, 50)],
    input: { checkIn: "2026-06-20", checkOut: "2026-06-21", adults: 2 },
  });
  assert.ok(result);
  assert.equal(result!.nights[0].grossCents, 8000);
});

test("resolveStayAccommodation returns null when not linked or no calendar (fallback to category)", () => {
  assert.equal(resolveStayAccommodation({ roomType: null, ratePlan, rateCalendar: [rate("2026-06-20", 10000)], input: { checkIn: "2026-06-20", checkOut: "2026-06-21", adults: 2 } }), null);
  assert.equal(resolveStayAccommodation({ roomType, ratePlan: null, rateCalendar: [rate("2026-06-20", 10000)], input: { checkIn: "2026-06-20", checkOut: "2026-06-21", adults: 2 } }), null);
  assert.equal(resolveStayAccommodation({ roomType, ratePlan, rateCalendar: [], input: { checkIn: "2026-06-20", checkOut: "2026-06-21", adults: 2 } }), null);
});

test("resolveStayAccommodation returns null when a stay night has no configured rate", () => {
  const result = resolveStayAccommodation({
    roomType,
    ratePlan,
    rateCalendar: [rate("2026-06-20", 10000)], // missing 2026-06-21
    input: { checkIn: "2026-06-20", checkOut: "2026-06-22", adults: 2 },
  });
  assert.equal(result, null);
});

function promo(overrides: Partial<PromotionRule>): PromotionRule {
  return { id: "promo-1", name: "Promo", code: null, promotion_type: "PERCENTAGE", value: 10, min_nights: null, max_nights: null, booking_window_min_days: null, booking_window_max_days: null, stay_date_from: null, stay_date_to: null, stackable: false, priority: 10, active: true, ...overrides };
}

test("resolveStayAccommodation applies a percentage promotion as discount, total stays consistent", () => {
  const result = resolveStayAccommodation({
    roomType,
    ratePlan,
    rateCalendar: [rate("2026-06-20", 10000)],
    promotionRules: [promo({ promotion_type: "PERCENTAGE", value: 10 })],
    input: { checkIn: "2026-06-20", checkOut: "2026-06-21", adults: 2 },
  });
  assert.ok(result);
  assert.equal(result!.subtotalCents, 10000);
  assert.equal(result!.discountCents, 1000);
  assert.equal(result!.taxCents, 0);
  assert.equal(result!.totalCents, 9000);
  assert.equal(result!.totalCents, result!.subtotalCents - result!.discountCents + result!.taxCents);
});

test("resolveStayAccommodation surfaces added (non-included) taxes in taxCents", () => {
  const tax: TaxRule = { id: "tax-1", name: "City tax", tax_type: "FIXED_PER_PERSON_PER_NIGHT", value: 300, applies_to: "TOTAL", min_age: null, max_age: null, included_in_price: false, active: true };
  const result = resolveStayAccommodation({
    roomType,
    ratePlan,
    rateCalendar: [rate("2026-06-20", 10000)],
    taxRules: [tax],
    input: { checkIn: "2026-06-20", checkOut: "2026-06-21", adults: 2 },
  });
  assert.ok(result);
  assert.equal(result!.subtotalCents, 10000);
  assert.equal(result!.taxCents, 600); // 300 * 2 persons * 1 night
  assert.equal(result!.totalCents, 10600);
});

test("resolveStayAccommodation keeps included taxes inside the nightly gross (taxCents 0)", () => {
  const tax: TaxRule = { id: "tax-2", name: "VAT", tax_type: "PERCENTAGE", value: 10, applies_to: "TOTAL", min_age: null, max_age: null, included_in_price: true, active: true };
  const result = resolveStayAccommodation({
    roomType,
    ratePlan,
    rateCalendar: [rate("2026-06-20", 10000)],
    taxRules: [tax],
    input: { checkIn: "2026-06-20", checkOut: "2026-06-21", adults: 2 },
  });
  assert.ok(result);
  assert.equal(result!.taxCents, 0);
  assert.equal(result!.totalCents, 10000);
});

test("resolveStayAccommodation returns null for unsupported pricing models", () => {
  const result = resolveStayAccommodation({
    roomType,
    ratePlan: { ...ratePlan, pricing_model: "PER_PERSON" },
    rateCalendar: [rate("2026-06-20", 10000)],
    input: { checkIn: "2026-06-20", checkOut: "2026-06-21", adults: 2 },
  });
  assert.equal(result, null);
});
