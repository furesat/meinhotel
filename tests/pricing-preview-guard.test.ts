import test from "node:test";
import assert from "node:assert/strict";
import { checkPreviewAgreement, parsePreviewedTotal } from "../lib/reservation-pricing/preview-guard";

// The operator must commit the price they were SHOWN: the echoed preview total
// is compared against the server's own recomputation and a divergence is
// rejected. The echo is never a source of truth — only an assertion.

test("matching preview and server totals are accepted", () => {
  assert.deepEqual(checkPreviewAgreement(20000, 20000), { ok: true });
});

test("a diverged preview is rejected with both totals", () => {
  const result = checkPreviewAgreement(20000, 33000);
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.previewedTotalCents, 20000);
    assert.equal(result.computedTotalCents, 33000);
  }
});

test("no echo (no preview was shown) accepts the server total", () => {
  assert.deepEqual(checkPreviewAgreement(null, 20000), { ok: true });
  assert.deepEqual(checkPreviewAgreement(undefined, 20000), { ok: true });
  assert.deepEqual(checkPreviewAgreement(Number.NaN, 20000), { ok: true });
});

test("a zero previewed total is a real value, not a missing echo", () => {
  assert.equal(checkPreviewAgreement(0, 0).ok, true);
  assert.equal(checkPreviewAgreement(0, 500).ok, false, "0 vs 500 is a genuine mismatch");
});

test("parsePreviewedTotal reads integers and rejects junk", () => {
  assert.equal(parsePreviewedTotal("20000"), 20000);
  assert.equal(parsePreviewedTotal("0"), 0);
  assert.equal(parsePreviewedTotal(""), null);
  assert.equal(parsePreviewedTotal("   "), null);
  assert.equal(parsePreviewedTotal(null), null);
  assert.equal(parsePreviewedTotal("abc"), null);
  assert.equal(parsePreviewedTotal("-5"), null, "a negative total is never valid");
});
