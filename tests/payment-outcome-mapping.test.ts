import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { classifyPaymentError, paymentOutcomeMessage, shouldResumeFiscalization, type PaymentTransactionOutcome } from "../lib/payments/transactions";

// The database groups several distinct business errors under one SQLSTATE. The
// classifier must key on the controlled machine token first, so tokens that
// share a SQLSTATE still resolve to different typed outcomes.
describe("payment outcome classification", () => {
  it("PT422 + cash_disabled maps to cash_disabled (not invalid_payment_target)", () => {
    assert.equal(classifyPaymentError({ code: "PT422", message: "cash_disabled" }).kind, "cash_disabled");
  });
  it("PT422 + invalid_payment_target maps to invalid_payment_target", () => {
    assert.equal(classifyPaymentError({ code: "PT422", message: "invalid_payment_target" }).kind, "invalid_payment_target");
  });
  it("PT409 + invoice_reservation_mismatch maps to invoice_reservation_mismatch (not invalid_fiscal_transition)", () => {
    assert.equal(classifyPaymentError({ code: "PT409", message: "invoice_reservation_mismatch" }).kind, "invoice_reservation_mismatch");
  });
  it("PT409 + invalid_fiscal_transition maps to invalid_fiscal_transition", () => {
    assert.equal(classifyPaymentError({ code: "PT409", message: "invalid_fiscal_transition" }).kind, "invalid_fiscal_transition");
  });
  it("two tokens sharing PT422 resolve to two different kinds", () => {
    const a = classifyPaymentError({ code: "PT422", message: "cash_disabled" }).kind;
    const b = classifyPaymentError({ code: "PT422", message: "invalid_payment_target" }).kind;
    assert.notEqual(a, b);
  });
  it("two tokens sharing PT409 resolve to two different kinds", () => {
    const a = classifyPaymentError({ code: "PT409", message: "invoice_reservation_mismatch" }).kind;
    const b = classifyPaymentError({ code: "PT409", message: "invalid_fiscal_transition" }).kind;
    assert.notEqual(a, b);
  });

  it("maps each controlled token to its intended outcome", () => {
    const cases: Array<[string, string, PaymentTransactionOutcome["kind"]]> = [
      ["PT400", "payment_idempotency_key_required", "invalid_payment_target"],
      ["PT401", "payment_forbidden", "forbidden"],
      ["PT404", "payment_not_found", "not_found"],
      ["PT423", "folio_locked", "folio_locked"],
      ["PT422", "cash_disabled", "cash_disabled"],
      ["PT422", "invalid_payment_target", "invalid_payment_target"],
      ["PT409", "invoice_reservation_mismatch", "invoice_reservation_mismatch"],
      ["PT409", "invalid_fiscal_transition", "invalid_fiscal_transition"],
      ["PT431", "payment_idempotency_conflict", "idempotency_conflict"],
    ];
    for (const [code, message, expected] of cases) {
      assert.equal(classifyPaymentError({ code, message }).kind, expected, `${code}+${message}`);
    }
  });

  it("idempotency_key_required carries an explicit detail message, not a generic one", () => {
    const outcome = classifyPaymentError({ code: "PT400", message: "payment_idempotency_key_required" });
    assert.equal(outcome.kind, "invalid_payment_target");
    // `"message" in outcome` narrows away the "ok" member without a literal compare.
    assert.ok("message" in outcome && /request key/i.test(paymentOutcomeMessage(outcome)));
  });

  it("falls back to SQLSTATE when no controlled token is present", () => {
    assert.equal(classifyPaymentError({ code: "PT404", message: "some lower-level error" }).kind, "not_found");
    assert.equal(classifyPaymentError({ code: "PT401" }).kind, "forbidden");
    assert.equal(classifyPaymentError({ code: "PT431" }).kind, "idempotency_conflict");
  });

  it("detects the migration-unavailable case", () => {
    assert.equal(classifyPaymentError({ code: "42883", message: "function create_pms_payment does not exist" }).kind, "migration_unavailable");
    assert.equal(classifyPaymentError({ message: "Could not find create_pms_payment in the schema cache" }).kind, "migration_unavailable");
  });

  it("never maps a raw 23505 unique_violation to a success or a swallowed outcome", () => {
    // The RPC catches 23505 internally; if it ever leaked it must not be silently ok.
    const outcome = classifyPaymentError({ code: "23505", message: "duplicate key value violates unique constraint" });
    assert.equal(outcome.kind, "error");
  });

  it("does not parse arbitrary human sentences into business outcomes", () => {
    // A message that merely contains a token word must not be treated as that token.
    assert.equal(classifyPaymentError({ code: "PT409", message: "the cash_disabled setting is off" }).kind, "invalid_fiscal_transition");
    assert.equal(classifyPaymentError({ code: "PT500", message: "unexpected: invalid_payment_target happened somewhere" }).kind, "error");
  });

  it("every non-ok PaymentTransactionOutcome kind is reachable through the classifier", () => {
    const reachable = new Set<string>();
    for (const e of [
      { code: "PT404", message: "payment_not_found" },
      { code: "PT401", message: "payment_forbidden" },
      { code: "PT423", message: "folio_locked" },
      { code: "PT422", message: "cash_disabled" },
      { code: "PT422", message: "invalid_payment_target" },
      { code: "PT409", message: "invoice_reservation_mismatch" },
      { code: "PT431", message: "payment_idempotency_conflict" },
      { code: "PT409", message: "invalid_fiscal_transition" },
      { code: "42883", message: "function create_pms_payment does not exist" },
      { code: "XX000", message: "boom" },
    ]) {
      reachable.add(classifyPaymentError(e).kind);
    }
    for (const kind of [
      "not_found", "forbidden", "folio_locked", "cash_disabled", "invalid_payment_target",
      "invoice_reservation_mismatch", "idempotency_conflict", "invalid_fiscal_transition",
      "migration_unavailable", "error",
    ]) {
      assert.ok(reachable.has(kind), `kind ${kind} should be reachable`);
    }
  });
});

// Item 8: fiscal-replay recovery policy. A payment recorded as `pending` whose
// server crashed before the provider call must resume fiscalization when the
// browser retries and receives an idempotent replay — not be stranded, and not
// create a second payment (the RPC already guaranteed one row).
describe("fiscal-replay recovery policy", () => {
  it("resumes fiscalization for a freshly created pending payment", () => {
    assert.equal(shouldResumeFiscalization({ created: true, needsFiscalization: true }), true);
  });
  it("resumes fiscalization for an idempotent replay of a still-pending payment", () => {
    // created=false (replay) but the row is still pending → MUST resume.
    assert.equal(shouldResumeFiscalization({ created: false, needsFiscalization: true }), true);
  });
  it("does not resume when the payment does not need fiscalization", () => {
    assert.equal(shouldResumeFiscalization({ created: true, needsFiscalization: false }), false);
    assert.equal(shouldResumeFiscalization({ created: false, needsFiscalization: false }), false);
  });
});
