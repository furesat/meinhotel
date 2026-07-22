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
const posRoute = readFileSync("app/api/pos/charge/route.ts", "utf8");
const appErrors = readFileSync("lib/app-errors.ts", "utf8");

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

// ── round 5: POS + correction integrity source invariants ────────────────────

test("the external POS route requires a stable idempotency key (no random fallback)", () => {
  assert.ok(!/crypto\.randomUUID\(\)/.test(posRoute), "the POS route must not mint a random key");
  // The key comes from the body OR the Idempotency-Key header and is reconciled.
  assert.ok(/idempotency-key/i.test(posRoute), "reads the Idempotency-Key header");
  assert.ok(/pos_idempotency_key_required/.test(posRoute), "rejects a missing/malformed key");
  assert.ok(/pos_idempotency_key_mismatch/.test(posRoute), "rejects a body/header key mismatch");
  // Length/format mirror the database validator (8–200 chars).
  assert.ok(/< 8|length < 8/.test(posRoute) && /> 200|length > 200/.test(posRoute), "validates the 8–200 char bound");
});

test("row-action reason is operator-entered, NOT synthesized", () => {
  // The removed behaviour: a hidden reason built from `${label}: ${description}`.
  assert.ok(!/\$\{label\}:\s*\$\{description\}/.test(rowActions), "no synthesized `label: description` reason");
  assert.ok(!/type="hidden"\s+name="reason"/.test(rowActions), "reason is not a hidden field");
  // The new behaviour: a required, editable reason input inside a confirm dialog.
  assert.ok(/useState/.test(rowActions), "the action opens a dialog (client state)");
  assert.ok(/name="reason"[\s\S]*required/.test(rowActions), "the reason input is required");
  assert.ok(/minLength=\{3\}/.test(rowActions) && /maxLength=\{500\}/.test(rowActions), "reason length is bounded 3–500");
  // The stable per-operation idempotency token is preserved.
  assert.ok(/idemToken\.current\s*\?\?=/.test(rowActions), "reuses one stable token per operation");
});

test("corrections are crediting-only in the schema and UI (transfer/split removed)", () => {
  assert.ok(/entry_type:\s*z\.enum\(\["refund",\s*"discount"\]\)/.test(validations), "correction schema accepts only refund/discount");
  assert.ok(!/z\.enum\(\["refund",\s*"discount",\s*"transfer"/.test(validations), "transfer/split no longer in the enum");
  assert.ok(!/<option value="transfer"/.test(panel), "no transfer option in the correction select");
  assert.ok(!/<option value="split"/.test(panel), "no split option in the correction select");
});

test("the new POS/correction/transfer error codes are typed and mapped", () => {
  for (const code of [
    "pos_idempotency_key_required",
    "pos_idempotency_key_mismatch",
    "pos_item_invalid",
    "pos_quantity_invalid",
    "folio_transfer_invalid",
    "folio_transfer_same_target",
    "folio_transfer_exceeds_remaining",
    "folio_correction_exceeds_remaining",
    "guest_relation_probe_forbidden",
    "financial_capability_v3_required",
    "financial_capability_v4_required",
    "folio_source_not_allocatable",
    "folio_transfer_source_mismatch",
    "folio_source_allocation_exceeded",
  ]) {
    assert.ok(appErrors.includes(`"${code}"`), `${code} present in the AppErrorCode union`);
  }
  // Source-type and source-mismatch failures are DISTINGUISHABLE — their markers
  // are ordered before the generic folio_source_invalid / folio_transfer_invalid.
  const notAlloc = appErrors.indexOf('/folio_source_not_allocatable/i');
  const genericSource = appErrors.indexOf('/folio_source_invalid/i');
  const mismatch = appErrors.indexOf('/folio_transfer_source_mismatch/i');
  const genericTransfer = appErrors.indexOf('/folio_transfer_invalid/i');
  assert.ok(notAlloc > 0 && notAlloc < genericSource, "source-not-allocatable precedes the generic source catch");
  assert.ok(mismatch > 0 && mismatch < genericTransfer, "transfer-source-mismatch precedes the generic transfer catch");
  // The internal guest helper's function-level denial maps to a typed message,
  // ordered BEFORE the generic permission_denied|42501 catch.
  const probeIdx = appErrors.indexOf("permission denied for function pms_guest_in_reservation");
  const genericIdx = appErrors.indexOf("permission_denied|42501");
  assert.ok(probeIdx > 0 && probeIdx < genericIdx, "guest-probe marker precedes the generic 42501 catch");
});
