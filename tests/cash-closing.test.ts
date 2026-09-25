import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  closingDifference,
  hotelDayWindow,
  parseMoneyInput,
  summarizeByCashier,
  summarizeDay,
  zonedMidnightUtc,
  type CashierPayment,
} from "../lib/payments/cash-closing";
import { hasPermission } from "../lib/auth/permissions";

test("hotel day window follows the hotel's time zone, including DST days", () => {
  assert.deepEqual(hotelDayWindow("2026-09-25", "Europe/Istanbul"), {
    start: "2026-09-24T21:00:00.000Z",
    end: "2026-09-25T21:00:00.000Z",
  });
  // Vienna switches from CEST (+2) to CET (+1) on 2026-10-25: a 25-hour day.
  assert.deepEqual(hotelDayWindow("2026-10-25", "Europe/Vienna"), {
    start: "2026-10-24T22:00:00.000Z",
    end: "2026-10-25T23:00:00.000Z",
  });
  assert.equal(zonedMidnightUtc("2026-09-25", "UTC").toISOString(), "2026-09-25T00:00:00.000Z");
  assert.equal(zonedMidnightUtc("2026-09-25", "Not/AZone").toISOString(), "2026-09-25T00:00:00.000Z");
});

const pay = (id: string, over: Partial<CashierPayment>): CashierPayment => ({
  id,
  type: "charge",
  method: "cash",
  amount_cents: 1_000,
  currency: "EUR",
  paid_at: "2026-09-25T10:00:00Z",
  created_by: "ayse",
  ...over,
});

test("totals are per cashier, per currency and per method — currencies never mix", () => {
  const rows = [
    pay("1", {}),
    pay("2", { amount_cents: 2_500 }),
    pay("3", { type: "refund", amount_cents: 500 }),
    pay("4", { method: "card", amount_cents: 7_000 }),
    pay("5", { currency: "TRY", amount_cents: 150_000 }),
    pay("6", { created_by: "mehmet", amount_cents: 4_000 }),
    pay("7", { created_by: null, method: "online", amount_cents: 9_900 }),
  ];
  const [ayse, mehmet, unknown] = summarizeByCashier(rows);
  assert.equal(ayse.cashierId, "ayse");
  assert.deepEqual(ayse.currencies.map((c) => c.currency), ["EUR", "TRY"]);
  const eur = ayse.currencies[0];
  assert.deepEqual(eur.byMethod.cash, { chargesCents: 3_500, refundsCents: 500, netCents: 3_000, count: 3 });
  assert.equal(eur.byMethod.card.netCents, 7_000);
  assert.equal(eur.cashNetCents, 3_000);
  assert.equal(eur.netCents, 10_000);
  assert.equal(ayse.currencies[1].cashNetCents, 150_000);
  assert.equal(mehmet.cashierId, "mehmet");
  assert.equal(unknown.cashierId, null, "legacy rows without cashier are listed last");

  const day = summarizeDay(rows);
  assert.deepEqual(day.map((c) => [c.currency, c.netCents]), [["EUR", 23_900], ["TRY", 150_000]]);
});

test("drawer difference: counted − (float + cash net)", () => {
  assert.deepEqual(closingDifference({ openingFloatCents: 10_000, expectedCashNetCents: 3_000, countedCashCents: 12_500 }), {
    expectedDrawerCents: 13_000,
    differenceCents: -500,
  });
  assert.equal(closingDifference({ openingFloatCents: 0, expectedCashNetCents: 3_000, countedCashCents: 3_000 }).differenceCents, 0);
});

test("cashier money input accepts TR/DE and EN formats", () => {
  assert.equal(parseMoneyInput("1.234,50"), 123_450);
  assert.equal(parseMoneyInput("1234.5"), 123_450);
  assert.equal(parseMoneyInput("1,234.50"), 123_450);
  assert.equal(parseMoneyInput("12"), 1_200);
  assert.equal(parseMoneyInput(" 0 "), 0);
  assert.equal(parseMoneyInput(""), null);
  assert.equal(parseMoneyInput("abc"), null);
});

test("closing the drawer: desk + accounting; reviewing everyone: managers + accounting", () => {
  assert.equal(hasPermission("front_office", "cash.close"), true);
  assert.equal(hasPermission("accounting", "cash.close"), true);
  assert.equal(hasPermission("housekeeping", "cash.close"), false);
  assert.equal(hasPermission("front_office", "cash.review"), false);
  assert.equal(hasPermission("manager", "cash.review"), true);
  assert.equal(hasPermission("accounting", "cash.review"), true);
});

test("migration: closings are append-only, tenant-scoped and unique per cashier/day/currency", () => {
  const sql = readFileSync("supabase/migrations/20260925150000_cash_closings.sql", "utf8");
  assert.match(sql, /unique \(hotel_id, business_date, cashier_user_id, currency\)/);
  assert.match(sql, /before update or delete on public\.cash_closings/);
  assert.doesNotMatch(sql, /create policy "cash_closings_update/);
  assert.match(sql, /cashier_user_id = auth\.uid\(\)/);
});
