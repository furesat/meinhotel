import test from "node:test";
import assert from "node:assert/strict";
import { averageNightlyCents, buildQuote } from "../lib/website/quote";
import { availablePaymentModes, paymentSplit, resolvePaymentMode } from "../lib/website/payment";
import type { BookingOption } from "../lib/booking/search";

const OPTION: BookingOption = {
  roomTypeId: "rt-1",
  roomTypeName: "Deluxe",
  ratePlanId: "rp-1",
  ratePlanCode: "BAR",
  ratePlanName: "Best Available Rate",
  mealPlan: "BB",
  boardName: "Frühstück",
  availableRooms: 4,
  nights: 3,
  totalCents: 45_000,
  currency: "EUR",
  taxCents: 3_000,
  nightly: [],
  refundable: true,
  cancellationPolicy: "Kostenfrei bis 14 Tage vor Anreise.",
};

const EXTRAS = [
  { extraId: "e1", code: "BRK", label: "Breakfast", pricingMode: "per_person_night" as const, quantity: 1, unitPriceCents: 1500, totalCents: 9000 },
];

test("the quote multiplies the rate-engine price per room and adds server-priced extras", () => {
  const quote = buildQuote({ option: OPTION, rooms: 2, adults: 2, childAges: [5], extras: EXTRAS, paymentMode: "pay_at_hotel" });
  assert.equal(quote.roomsTotalCents, 90_000);
  assert.equal(quote.extrasTotalCents, 9_000);
  assert.equal(quote.totalCents, 99_000);
  assert.equal(quote.taxCents, 6_000); // taxes are inside the rate total, reported separately
  assert.equal(quote.room.unitTotalCents, 45_000);
  assert.equal(quote.room.rooms, 2);
  assert.equal(quote.nights, 3);
  assert.equal(quote.currency, "EUR");
  assert.equal(quote.room.refundable, true);
  assert.equal(averageNightlyCents(quote), 15_000);
});

test("pay at hotel owes nothing now — nothing is invented about payments", () => {
  const quote = buildQuote({ option: OPTION, rooms: 1, adults: 2, childAges: [], extras: [], paymentMode: "pay_at_hotel" });
  assert.deepEqual(quote.payment, { mode: "pay_at_hotel", dueNowCents: 0, dueAtHotelCents: 45_000, status: "due_at_hotel" });
});

test("payment split covers every future mode without processing money", () => {
  assert.deepEqual(paymentSplit(10_000, "prepaid"), { dueNowCents: 10_000, dueAtHotelCents: 0, status: "pending" });
  assert.deepEqual(paymentSplit(10_000, "deposit", { depositPercent: 30 }), { dueNowCents: 3_000, dueAtHotelCents: 7_000, status: "pending" });
  assert.deepEqual(paymentSplit(10_000, "card_guarantee"), { dueNowCents: 0, dueAtHotelCents: 10_000, status: "pending" });
  assert.deepEqual(paymentSplit(-5, "pay_at_hotel"), { dueNowCents: 0, dueAtHotelCents: 0, status: "due_at_hotel" });
});

test("a mode without a payment provider can never be offered or forced", () => {
  assert.deepEqual(availablePaymentModes(["pay_at_hotel", "deposit"]), ["pay_at_hotel"]);
  assert.deepEqual(availablePaymentModes(["deposit"], { providerConfigured: true }), ["deposit"]);
  assert.deepEqual(availablePaymentModes(null), ["pay_at_hotel"]);
  assert.deepEqual(availablePaymentModes(["nonsense"]), ["pay_at_hotel"]);

  const available = availablePaymentModes(["pay_at_hotel"]);
  assert.deepEqual(resolvePaymentMode(undefined, available), { ok: true, mode: "pay_at_hotel" });
  assert.deepEqual(resolvePaymentMode("prepaid", available), { ok: false, reason: "unsupported" });
  assert.deepEqual(resolvePaymentMode("junk", available), { ok: false, reason: "unsupported" });
});
