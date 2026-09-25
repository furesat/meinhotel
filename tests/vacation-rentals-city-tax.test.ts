import assert from "node:assert/strict";
import test from "node:test";
import { applyPropertyCityTax, computeCityTax, DEFAULT_CITY_TAX_POLICY, type CityTaxPolicy } from "../lib/city-tax/city-tax";
import { buildGuestRegister, municipalityKey, registerByArea, type RegisterCard } from "../lib/meldewesen/guest-register";

const hotel: CityTaxPolicy = { ...DEFAULT_CITY_TAX_POLICY, unitCents: 220, childrenExempt: true, maxNights: 0 };

test("applyPropertyCityTax: own amount, own percent, or the hotel policy", () => {
  assert.equal(applyPropertyCityTax(hotel, null), hotel);
  assert.equal(applyPropertyCityTax(hotel, { city_tax_cents: null, city_tax_mode: "per_person_night" }), hotel);
  assert.deepEqual(applyPropertyCityTax(hotel, { city_tax_cents: 150 }), { ...hotel, unitCents: 150, percent: 0 });
  const vienna = applyPropertyCityTax(hotel, { city_tax_mode: "percent_of_accommodation", city_tax_percent: "3.2", city_tax_cents: 150 });
  assert.equal(vienna.mode, "percent_of_accommodation");
  assert.equal(vienna.percent, 3.2);
  assert.equal(vienna.childrenExempt, true);
  // Percent mode without a percent falls back to the per-person amount.
  assert.deepEqual(applyPropertyCityTax(hotel, { city_tax_mode: "percent_of_accommodation", city_tax_percent: null, city_tax_cents: 90 }).unitCents, 90);
  assert.equal(computeCityTax(vienna, { adults: 2, children: 0, nights: 3, accommodationNetCents: 30000 })?.totalCents, 960);
});

const card = (id: string, propertyId: string | null, over: Partial<RegisterCard> = {}): RegisterCard => ({
  id,
  reservationId: `r-${id}`,
  reservationStatus: "checked_out",
  occupantStatus: "DEPARTED",
  roomNumber: id,
  role: "PRIMARY",
  legal_first_name: "A",
  legal_last_name: "B",
  birth_date: "1980-01-01",
  nationality: "AT",
  address_line: "x",
  zip: "1",
  city: "y",
  country: "AT",
  arrival_date: "2026-09-01",
  departure_date: "2026-09-04",
  propertyId,
  ...over,
});

test("guest register: per-card Ortstaxe and split by municipality", () => {
  const properties = new Map<string, { city_tax_cents?: number; city_tax_mode?: string; city_tax_percent?: number; municipality: string }>([
    ["p-see", { city_tax_cents: 100, municipality: "Seeboden" }],
    ["p-wien", { city_tax_mode: "percent_of_accommodation", city_tax_percent: 3.2, municipality: "Wien" }],
  ]);
  const cards = [
    card("h1", null),
    card("h2", null, { role: "CHILD", age_at_checkin: 5, birth_date: null }),
    card("s1", "p-see"),
    card("w1", "p-wien"),
  ];
  const summary = buildGuestRegister(cards, { start: "2026-09-01", end: "2026-10-01" }, (c) => applyPropertyCityTax(hotel, c.propertyId ? properties.get(c.propertyId) : null));
  assert.equal(summary.nights, 12);
  assert.equal(summary.liableNights, 9);
  assert.equal(summary.cityTaxCents, 3 * 220 + 3 * 100); // Vienna percent row not in the per-person sum
  const areas = registerByArea(summary, (row) => {
    const p = row.propertyId ? properties.get(row.propertyId) : null;
    return p ? { key: municipalityKey(p.municipality, null)!, label: p.municipality } : { key: "hotel", label: "Hotel" };
  });
  assert.deepEqual(
    areas.map((a) => [a.key, a.summary.guests, a.summary.nights, a.summary.cityTaxCents]),
    [
      ["hotel", 2, 6, 660],
      ["m:seeboden", 1, 3, 300],
      ["m:wien", 1, 3, null],
    ],
  );
});

test("guest register keeps the single-policy behaviour", () => {
  const percent: CityTaxPolicy = { ...hotel, mode: "percent_of_accommodation", percent: 3.2 };
  assert.equal(buildGuestRegister([], { start: "2026-09-01", end: "2026-10-01" }, percent).cityTaxCents, null);
  assert.equal(buildGuestRegister([], { start: "2026-09-01", end: "2026-10-01" }, hotel).cityTaxCents, 0);
});

test("municipalityKey normalizes and falls back to the city", () => {
  assert.equal(municipalityKey(" Wien ", "x"), "m:wien");
  assert.equal(municipalityKey("", "Bad Gastein"), "m:bad gastein");
  assert.equal(municipalityKey(null, null), null);
});
