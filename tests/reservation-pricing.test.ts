import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { buildReservationNightSnapshots, distributeTotalCents, applyFixedDiscount, applyPercentageDiscount, makeFreeNight, rateEngineNightToAutomaticInput } from "../lib/reservation-pricing/calculate";

test("reservations page does not select nonexistent rate_plans.currency", async () => {
  const page = await readFile("app/(app)/reservations/page.tsx", "utf8");
  assert.match(page, /loadDefinitionOptions\(supabase, "rate_plans", hotel\.id\)/);
  assert.doesNotMatch(page, /rate_plans[\s\S]{0,400}id, code, name, currency/);
  assert.doesNotMatch(page, /table === "rate_plans" \? "id, code, name, currency"/);
});

test("automatic reservation price snapshot keeps nightly rate-engine amounts", () => {
  const nights = buildReservationNightSnapshots({ checkIn: "2026-08-01", checkOut: "2026-08-03", mode: "automatic", automaticNights: [{ date: "2026-08-01", baseCents: 10000, taxCents: 1000 }, { date: "2026-08-02", baseCents: 20000, taxCents: 2000 }] });
  assert.deepEqual(nights.map((n) => n.finalCents), [11000, 22000]);
  assert.deepEqual(nights.map((n) => n.discountCents), [0, 0]);
  assert.equal(nights[0].source, "rate_engine");
});

test("automatic quote snapshot converts promotion discounts to positive nightly magnitudes", () => {
  const automatic = rateEngineNightToAutomaticInput({ date: "2026-08-01", baseCents: 20000, adultExtraCents: 0, childCents: 0, mealCents: 0, discountCents: -5000, taxCents: 1500, totalCents: 16500, appliedRules: [] });
  assert.deepEqual(automatic, { date: "2026-08-01", baseCents: 20000, discountCents: 5000, taxCents: 1500, finalCents: 16500 });
  const [night] = buildReservationNightSnapshots({ checkIn: "2026-08-01", checkOut: "2026-08-02", mode: "automatic", automaticNights: [automatic] });
  assert.equal(night.discountCents, 5000);
  assert.equal(night.finalCents, 16500);
});

test("automatic quote snapshot preserves taxes and final nightly amount", () => {
  const automatic = rateEngineNightToAutomaticInput({ date: "2026-08-01", baseCents: 12000, adultExtraCents: 3000, childCents: 1000, mealCents: 2000, discountCents: 0, taxCents: 1800, totalCents: 19800, appliedRules: [] });
  assert.equal(automatic.baseCents, 18000);
  assert.equal(automatic.taxCents, 1800);
  assert.equal(automatic.finalCents, 19800);
});

test("manual nightly price applies one amount to every night", () => {
  const nights = buildReservationNightSnapshots({ checkIn: "2026-08-01", checkOut: "2026-08-04", mode: "manual_nightly", manualNightlyCents: 15000 });
  assert.deepEqual(nights.map((n) => n.finalCents), [15000, 15000, 15000]);
  assert.ok(nights.every((n) => n.source === "manual_nightly"));
});

test("manual total price preserves automatic final-price proportions without adding discounts", () => {
  const nights = buildReservationNightSnapshots({ checkIn: "2026-08-01", checkOut: "2026-08-03", mode: "manual_total", manualTotalCents: 30000, automaticNights: [{ date: "2026-08-01", baseCents: 20000, discountCents: 10000, taxCents: 0, finalCents: 10000 }, { date: "2026-08-02", baseCents: 20000, discountCents: 0, taxCents: 0, finalCents: 20000 }] });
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

test("reservation pricing migration hardens helper grants, relationships and posting idempotency", async () => {
  const sql = await readFile("supabase/migrations/202607230001_reservation_pricing_snapshot.sql", "utf8");
  for (const token of [
    "migration_prerequisite_missing",
    "reservation_pricing_hotel_reservation_id_unique",
    "reservation_night_prices_hotel_pricing_reservation_fkey",
    "reservation_night_prices_hotel_reservation_folio_fkey",
    "validate_reservation_night_price",
    "revoke all on function public.recalculate_reservation_pricing_totals(uuid) from public, anon, authenticated, service_role",
    "has_hotel_role(p_hotel_id, array['owner','manager','front_office'])",
    "pms_folio_txn_guard",
    "pms_txn_idem_claim",
    "accommodation:",
    "zero_amount",
    "source,external_ref",
  ]) assert.ok(sql.includes(token), token);
  assert.doesNotMatch(sql, /grant execute on function public\.recalculate_reservation_pricing_totals\(uuid\) to authenticated/i);
});

test("saveReservationPricing loads automatic nights from the server rate engine", async () => {
  const action = await readFile("server/actions/reservation-pricing.ts", "utf8");
  assert.match(action, /loadReservationAutomaticQuote/);
  assert.match(action, /mode === "automatic" \? await loadReservationAutomaticQuote/);
  assert.match(action, /automaticNights: automatic\?\.nights/);
  assert.doesNotMatch(action, /mode,\n\s*manualNightlyCents:[\s\S]{0,120}manualTotalCents:[\s\S]{0,80}\}\);\n\s*const \{ error: rpcError \}/);
});

test("reservation pricing migration separates agreement and posting status", async () => {
  const sql = await readFile("supabase/migrations/202607230001_reservation_pricing_snapshot.sql", "utf8");
  assert.match(sql, /pricing_status text not null default 'draft' check \(pricing_status in \('draft','confirmed'\)\)/);
  assert.match(sql, /posting_status text not null default 'unposted' check \(posting_status in \('unposted','partially_posted','fully_posted'\)\)/);
  assert.doesNotMatch(sql, /pricing_status=case when coalesce\(x\.total_nights,0\)>0/);
});

test("pricing save RPC rejects incomplete or malformed nightly coverage", async () => {
  const sql = await readFile("supabase/migrations/202607230001_reservation_pricing_snapshot.sql", "utf8");
  for (const token of ["pricing_night_coverage_invalid", "pricing_duplicate_stay_date", "pricing_missing_stay_date", "pricing_math_invalid"]) {
    assert.ok(sql.includes(token), token);
  }
});

test("multi-night posting uses transactional RPC entry points instead of server loops", async () => {
  const action = await readFile("server/actions/reservation-pricing.ts", "utf8");
  const sql = await readFile("supabase/migrations/202607230001_reservation_pricing_snapshot.sql", "utf8");
  assert.match(action, /post_full_reservation_stay/);
  assert.doesNotMatch(action, /for \(const night of nights/);
  for (const fn of ["post_next_reservation_night", "post_reservation_business_date", "post_all_due_reservation_nights", "post_full_reservation_stay"]) assert.ok(sql.includes(fn), fn);
});

test("invoice creation reconciles posted accommodation before confirmed snapshots", async () => {
  const action = await readFile("server/actions/invoices.ts", "utf8");
  assert.match(action, /loadPostedAccommodationNights/);
  assert.match(action, /reconciledSnapshot/);
  assert.match(action, /confirmedPricing\.nights\.filter\(\(night\) => !postedDates\.has\(night\.stay_date\)\)/);
});
