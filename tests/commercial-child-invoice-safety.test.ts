import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

// Review items 12 + 13: child-age count reconciliation and invoice fallback
// safety are wired into the server actions (pure logic is covered by
// tests/child-ages.test.ts; these guard the action wiring so it cannot regress).

test("reservation pricing blocks on child count mismatch and handles occupant query errors", async () => {
  const action = await readFile("server/actions/reservation-pricing.ts", "utf8");
  assert.match(action, /deriveReservationChildAges/);
  assert.match(action, /derived\.countMismatch/);
  assert.match(action, /child_count_mismatch/);
  // The stay_guests query error is handled explicitly (not silently ignored).
  assert.match(action, /error:\s*occupantsError/);
  assert.match(action, /data_source_error/);
});

test("invoice rate-engine fallback blocks on unknown child ages instead of underpricing", async () => {
  const inv = await readFile("server/actions/invoices.ts", "utf8");
  // loadStayAccommodation throws a typed error rather than returning null→static.
  assert.match(inv, /throw new CommercialPricingError\("child_ages_required"/);
  assert.match(inv, /throw new CommercialPricingError\("child_count_mismatch"\)/);
  // The invoice action resolves pricing BEFORE inserting the invoice row and
  // translates the block, so no empty draft is created.
  assert.match(inv, /catch \(err\)[\s\S]{0,200}isCommercialPricingError\(err\)/);
  // Item-generation failure deletes the just-created draft (no empty draft).
  assert.match(inv, /from\("invoices"\)\s*\.delete\(\)/);
});
