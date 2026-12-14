import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const read = (path: string) => readFileSync(path, "utf8");
test("operational sales never substitute demo sales", () => {
  const report = read("components/pos/bar/reports-screen.tsx");
  assert.doesNotMatch(report, /DEMO_HOURLY|DEMO_TOP|settledCount\s*:\s*48/);
  assert.match(report, /const dayTotal = data.daily.totalCents/);
});
test("unverified live catalog and unsupported settlements fail safely", () => {
  const page = read("app/(pos)/bar-pos/page.tsx");
  assert.doesNotMatch(page, /seedHotelDefaults\(/);
  assert.match(page, /allergens: null/);
  const payment = read("components/pos/bar/payments-screen.tsx");
  assert.match(payment, /if \(unsupportedSettlement\) return ctrl.toastErr/);
  assert.doesNotMatch(read("components/pos/bar/bar-pos-app.tsx"), /quickAddPosItemManual\(/);
});
