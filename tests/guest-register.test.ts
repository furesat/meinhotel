import test from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_CITY_TAX_POLICY } from "../lib/city-tax/city-tax";
import { buildGuestRegister, guestRegisterCsvRows, monthPeriod, nightsInPeriod, type RegisterCard } from "../lib/meldewesen/guest-register";
import { buildCsvContent } from "../lib/front-office/csv";

test("month periods and nights inside them", () => {
  assert.deepEqual(monthPeriod("2026-09"), { start: "2026-09-01", end: "2026-10-01" });
  assert.deepEqual(monthPeriod("2026-12"), { start: "2026-12-01", end: "2027-01-01" });
  assert.equal(monthPeriod("2026-13"), null);
  assert.equal(monthPeriod("x"), null);
  assert.equal(nightsInPeriod("2026-08-30", "2026-09-03", "2026-09-01", "2026-10-01"), 2);
  assert.equal(nightsInPeriod("2026-09-29", "2026-10-02", "2026-09-01", "2026-10-01"), 2);
  assert.equal(nightsInPeriod("2026-10-01", "2026-10-02", "2026-09-01", "2026-10-01"), 0);
});

const card = (id: string, over: Partial<RegisterCard>): RegisterCard => ({
  id,
  reservationId: `r-${id}`,
  reservationStatus: "checked_out",
  occupantStatus: "DEPARTED",
  roomNumber: "101",
  role: "PRIMARY",
  legal_first_name: "Anna",
  legal_last_name: "Huber",
  birth_date: "1985-04-02",
  nationality: "Österreich",
  address_line: "Hauptstraße 1",
  zip: "6020",
  city: "Innsbruck",
  country: "AT",
  arrival_date: "2026-09-10",
  departure_date: "2026-09-13",
  ...over,
});

test("Nächtigungen and Ortstaxe for the month: only real stays, children exempt", () => {
  const policy = { ...DEFAULT_CITY_TAX_POLICY, unitCents: 250 };
  const summary = buildGuestRegister(
    [
      card("main", {}),
      card("kid", { role: "CHILD", age_at_checkin: 8, birth_date: null }),
      card("inhouse", { reservationStatus: "checked_in", occupantStatus: "IN_HOUSE", arrival_date: "2026-09-28", departure_date: "2026-10-03", nationality: "German" }),
      card("cancelled", { reservationStatus: "cancelled" }),
      card("removed", { occupantStatus: "REMOVED" }),
      card("expected", { reservationStatus: "confirmed", occupantStatus: "EXPECTED" }),
    ],
    monthPeriod("2026-09")!,
    policy,
  );
  assert.deepEqual(summary.rows.map((r) => r.id), ["main", "kid", "inhouse"]);
  assert.equal(summary.nights, 3 + 3 + 3);
  assert.equal(summary.liableNights, 6);
  assert.equal(summary.exemptNights, 3);
  assert.equal(summary.cityTaxCents, 1_500);
  // The German main guest has no travel document on file.
  assert.equal(summary.incomplete, 1);
  assert.deepEqual(summary.rows[2].missing, ["document_type", "document_number", "document_issue_date", "document_issued_by"]);

  assert.equal(buildGuestRegister([card("main", {})], monthPeriod("2026-09")!, { ...policy, mode: "percent_of_accommodation" }).cityTaxCents, null);
});

test("CSV export is injection-safe and keeps every register column", () => {
  const summary = buildGuestRegister([card("x", { legal_last_name: "=cmd()" })], monthPeriod("2026-09")!, DEFAULT_CITY_TAX_POLICY);
  const rows = guestRegisterCsvRows(summary.rows);
  assert.equal(rows[0].length, 19);
  assert.match(buildCsvContent(["h"], rows), /"'=cmd\(\)"/);
});
