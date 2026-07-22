// App-level guarantees for the financial idempotency corrections (round 4):
// server actions never mint a fresh idempotency key per execution, the supplied
// token is forwarded unchanged, and the correction reason has no synthesized
// fallback. These are source-text invariants (the DB-backed behaviour is proven
// in pms-reservation-integration.test.ts).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const folio = readFileSync("server/actions/folio.ts", "utf8");
const validations = readFileSync("lib/validations/folio.ts", "utf8");
const panel = readFileSync("components/front-office/folio-actions-panel.tsx", "utf8");
const picker = readFileSync("components/front-office/product-charge-picker.tsx", "utf8");
const rowActions = readFileSync("components/payments/folio-row-actions.tsx", "utf8");

test("server actions do NOT generate a fresh idempotency key per execution", () => {
  assert.ok(!/crypto\.randomUUID\(\)/.test(folio), "folio.ts must not mint a UUID inside the action");
  // The token is read from the form and forwarded unchanged to the RPC.
  assert.ok(/p_idempotency_key:\s*idempotency_key/.test(folio), "charge forwards the form token");
  assert.ok(/p_idempotency_key:\s*parsed\.data\.idempotency_key/.test(folio), "product charge forwards the form token");
});

test("the correction reason has NO synthesized fallback", () => {
  assert.ok(!/\$\{data\.entry_type\}\s*correction/.test(folio), "no generic '<type> correction' fallback");
  assert.ok(/p_reason:\s*reason/.test(folio), "the exact user-entered reason is forwarded");
  // The schema requires a reason and an idempotency token.
  assert.ok(/reason:\s*z\.string\(\)\.trim\(\)\.min\(3/.test(validations), "correction schema requires a >=3 char reason");
  assert.ok(/idempotency_key:\s*idempotencyKey/.test(validations), "schemas require the idempotency token");
});

test("folio forms supply a stable idempotency token (not a per-submit UUID field)", () => {
  assert.ok(/idempotency_key/.test(panel) && /useRef/.test(panel), "actions panel uses a ref-held token");
  assert.ok(/idempotency_key/.test(picker) && /useRef/.test(picker), "product picker uses a ref-held token");
  assert.ok(/idempotency_key/.test(rowActions), "row actions set an idempotency token");
  // The one-tap storno/refund must carry an entry-specific reason, not a blank.
  assert.ok(/name="reason"/.test(rowActions), "row actions post a reason");
  assert.ok(/name="reason"/.test(panel), "the correction form has a reason input");
});
