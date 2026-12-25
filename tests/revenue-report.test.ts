import test from "node:test";
import assert from "node:assert/strict";
import { aggregateRevenue, REVENUE_UNASSIGNED_KEY, revenueRows, type RevenueEntry, type RevenueInputRow } from "../lib/reports/revenue";

const rows: RevenueInputRow[] = [
  { amount_cents: 11000, tax_rate_percent: 10, source: "front_desk", department: "Bar", revenue_code: "BAR · Drinks" },
  { amount_cents: 5500, tax_rate_percent: 10, source: "pos", department: "Bar", revenue_code: "BAR · Drinks" },
  { amount_cents: 22000, tax_rate_percent: 10, source: "pos", department: "Restaurant", revenue_code: "RES · Food" },
  { amount_cents: 3000, tax_rate_percent: 0, source: "front_desk", department: null, revenue_code: null },
];

test("aggregateRevenue groups by department/revenue code and sums gross", () => {
  const report = aggregateRevenue(rows);
  const bar = report.lines.find((l) => l.department === "Bar");
  assert.ok(bar);
  assert.equal(bar!.grossCents, 16500); // 11000 + 5500
  assert.equal(bar!.count, 2);
  // net/tax derived from the 10% gross-inclusive rate: net 15000, tax 1500
  assert.equal(bar!.netCents, 15000);
  assert.equal(bar!.taxCents, 1500);
});

test("aggregateRevenue splits gross by source", () => {
  const report = aggregateRevenue(rows);
  const pos = report.bySource.find((s) => s.source === "pos");
  const desk = report.bySource.find((s) => s.source === "front_desk");
  assert.equal(pos!.grossCents, 27500); // 5500 + 22000
  assert.equal(desk!.grossCents, 14000); // 11000 + 3000
});

test("aggregateRevenue totals match the row sum and zero-rate rows carry no tax", () => {
  const report = aggregateRevenue(rows);
  assert.equal(report.totalGrossCents, 41500);
  assert.equal(report.totalNetCents + report.totalTaxCents, report.totalGrossCents);
  const unassigned = report.lines.find((l) => l.department === REVENUE_UNASSIGNED_KEY);
  assert.ok(unassigned);
  assert.equal(unassigned!.taxCents, 0);
});

test("aggregateRevenue lines are sorted by gross descending", () => {
  const report = aggregateRevenue(rows);
  for (let i = 1; i < report.lines.length; i += 1) {
    assert.ok(report.lines[i - 1].grossCents >= report.lines[i].grossCents);
  }
});

test("aggregateRevenue handles an empty input", () => {
  const report = aggregateRevenue([]);
  assert.equal(report.totalGrossCents, 0);
  assert.equal(report.lines.length, 0);
  assert.equal(report.bySource.length, 0);
});

test("cancellations and discounts reduce the department they correct", () => {
  const beer: RevenueEntry = { id: "beer", entry_type: "charge", amount_cents: 1200, tax_rate_percent: 20, source: "pos", department: "Bar", revenue_code: "BAR" };
  const night: RevenueEntry = { id: "night", entry_type: "charge", amount_cents: 11000, tax_rate_percent: 0, source: "accommodation", department: null, revenue_code: null };
  const storno: RevenueEntry = { id: "storno", entry_type: "refund", amount_cents: -1200, tax_rate_percent: null, source: "front_desk", source_entry_id: "beer", department: null, revenue_code: null };
  const report = aggregateRevenue(revenueRows([beer, night, storno], new Map([["beer", beer]]), { taxRatePercent: 10, department: "Logis" }));
  const line = (department: string) => report.lines.find((row) => row.department === department);
  assert.deepEqual([line("Bar")?.grossCents, line("Bar")?.taxCents], [0, 0]);
  assert.deepEqual([line("Logis")?.grossCents, line("Logis")?.netCents, line("Logis")?.taxCents], [11000, 10000, 1000]);
  assert.equal(report.totalGrossCents, 11000);
  assert.equal(line(REVENUE_UNASSIGNED_KEY), undefined);
});
