import assert from "node:assert/strict";
import test from "node:test";
import { accommodationByReservation, buildOwnerStatement, isMonth, monthRange, netOf, previousMonth, type StatementStay } from "../lib/vacation-rentals/owner-statement";
import { getOwnerStatementStrings } from "../lib/vacation-rentals/owner-statement-i18n";
import { buildOwnerStatementMail, statementLines } from "../lib/vacation-rentals/owner-statement-mail";

const stay = (id: string, checkIn: string, checkOut: string, gross: number | null, source: StatementStay["source"] = "reservation"): StatementStay => ({
  id,
  unit: "W1",
  guest: id,
  checkIn,
  checkOut,
  source,
  grossCents: gross,
  netCents: gross === null ? null : netOf(gross, 10),
});

test("month helpers", () => {
  assert.deepEqual(monthRange("2026-02"), { from: "2026-02-01", to: "2026-03-01", days: 28 });
  assert.deepEqual(monthRange("2026-12"), { from: "2026-12-01", to: "2027-01-01", days: 31 });
  assert.equal(previousMonth("2026-01-15"), "2025-12");
  assert.ok(isMonth("2026-09"));
  assert.ok(!isMonth("2026-13"));
  assert.ok(!isMonth("2026-9"));
  assert.equal(netOf(11000, 10), 10000);
  assert.equal(netOf(5000, 0), 5000);
});

test("buildOwnerStatement: departures in the month, commission on net, cleaning per departure", () => {
  const s = buildOwnerStatement({
    month: "2026-07",
    units: 2,
    stays: [
      stay("june-july", "2026-06-28", "2026-07-03", 55000), // departs in July: counts, 2 July nights
      stay("july", "2026-07-10", "2026-07-15", 66000),
      stay("july-aug", "2026-07-29", "2026-08-02", 44000), // departs in August: nights only
      stay("airbnb", "2026-07-20", "2026-07-25", null, "channel"),
      stay("open", "2026-07-26", "2026-07-28", null), // not invoiced yet
    ],
    entries: [
      { id: "e1", kind: "revenue", description: "Airbnb payout", amountCents: 55000, taxRatePercent: 10 },
      { id: "e2", kind: "expense", description: "Light bulbs", amountCents: 1500, taxRatePercent: 0 },
      { id: "e3", kind: "payout", description: "Advance", amountCents: 20000, taxRatePercent: 0 },
    ],
    commissionPercent: 20,
    cleaningFeeCents: 4000,
  });
  assert.deepEqual(s.stays.map((x) => x.id), ["june-july", "july", "airbnb", "open"]);
  assert.equal(s.nightsSold, 2 + 5 + 3 + 5 + 2);
  assert.equal(s.nightsAvailable, 62);
  assert.equal(s.invoicedGrossCents, 121000);
  assert.equal(s.invoicedNetCents, 110000);
  assert.equal(s.otherRevenueNetCents, 50000);
  assert.equal(s.revenueNetCents, 160000);
  assert.equal(s.vatCents, 11000 + 5000);
  assert.equal(s.commissionCents, 32000);
  assert.equal(s.cleanings, 4);
  assert.equal(s.cleaningCents, 16000);
  assert.equal(s.expensesCents, 1500);
  assert.equal(s.payoutCents, 160000 - 32000 - 16000 - 1500);
  assert.equal(s.openCents, s.payoutCents - 20000);
  assert.equal(s.uninvoicedStays, 1);
});

test("buildOwnerStatement: empty month and missing settings", () => {
  const s = buildOwnerStatement({ month: "2026-02", units: 0, stays: [], entries: [], commissionPercent: null, cleaningFeeCents: null });
  assert.equal(s.payoutCents, 0);
  assert.equal(s.occupancy, 0);
  assert.equal(s.commissionPercent, 0);
});

test("accommodationByReservation sums accommodation lines only", () => {
  const map = accommodationByReservation([
    { reservation_id: "r1", kind: "accommodation", line_gross_cents: 11000, tax_rate_percent: 10 },
    { reservation_id: "r1", kind: "accommodation", line_gross_cents: -1100, tax_rate_percent: 10 },
    { reservation_id: "r1", kind: "city_tax", line_gross_cents: 500, tax_rate_percent: 0 },
    { reservation_id: "r1", kind: "food", line_gross_cents: 3000, tax_rate_percent: 10 },
    { reservation_id: null, kind: "accommodation", line_gross_cents: 999, tax_rate_percent: 10 },
  ]);
  assert.deepEqual(map.get("r1"), { gross: 9900, net: 9000 });
  assert.equal(map.size, 1);
});

test("statement lines and e-mail", () => {
  const t = getOwnerStatementStrings("de");
  const s = buildOwnerStatement({ month: "2026-07", units: 1, stays: [stay("A<b>", "2026-07-01", "2026-07-04", 33000)], entries: [], commissionPercent: 12.5, cleaningFeeCents: 3000 });
  const money = (c: number) => `${(c / 100).toFixed(2)} €`;
  const lines = statementLines(s, t, money);
  assert.equal(lines.find((l) => l.label.startsWith("Verwaltungsprovision"))?.label, "Verwaltungsprovision 12.5%");
  assert.equal(lines.at(-1)?.cents, s.openCents);
  const mail = buildOwnerStatementMail({ statement: s, t, money, propertyName: "Haus <See>", monthLabel: "Juli 2026", senderName: "Verwaltung" });
  assert.equal(mail.subject, "Abrechnung Haus <See> – Juli 2026");
  assert.match(mail.html, /Haus &lt;See&gt;/);
  assert.match(mail.html, /A&lt;b&gt;/);
  assert.match(mail.text, /Auszahlung an Eigentümer: /);
});
