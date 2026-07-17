import type { SupabaseClient } from "@supabase/supabase-js";

export type PaymentTransactionOutcome =
  | { kind: "ok"; paymentId: string; created: boolean; idempotentReplay: boolean; fiscalStatus: string; needsFiscalization: boolean }
  | { kind: "not_found" | "forbidden" | "folio_locked" | "cash_disabled" | "invalid_payment_target" | "invoice_reservation_mismatch" | "idempotency_conflict" | "invalid_fiscal_transition" | "migration_unavailable" | "error"; message?: string };

type ErrorOutcome = Exclude<PaymentTransactionOutcome, { kind: "ok" }>;
type RpcClient = Pick<SupabaseClient, "rpc">;
type RpcError = { code?: string; message?: string } | null;

// The RPCs raise a stable, controlled machine token as the error message and a
// SQLSTATE as the errcode. Several tokens deliberately share a SQLSTATE
// (PT422 => invalid_payment_target AND cash_disabled; PT409 =>
// invoice_reservation_mismatch AND invalid_fiscal_transition), so the token is
// the *more specific* discriminator and MUST be consulted before the SQLSTATE.
const TOKEN_OUTCOMES: Record<string, ErrorOutcome> = {
  payment_idempotency_key_required: { kind: "invalid_payment_target", message: "Payment request key is required." },
  payment_forbidden: { kind: "forbidden" },
  payment_not_found: { kind: "not_found" },
  folio_locked: { kind: "folio_locked" },
  cash_disabled: { kind: "cash_disabled" },
  invalid_payment_target: { kind: "invalid_payment_target" },
  invoice_reservation_mismatch: { kind: "invoice_reservation_mismatch" },
  payment_idempotency_conflict: { kind: "idempotency_conflict" },
  invalid_fiscal_transition: { kind: "invalid_fiscal_transition" },
};

// Coarser SQLSTATE fallback for when a controlled token is not present (a raw
// driver error, a lower-level failure). Still typed, never a parsed sentence.
const SQLSTATE_OUTCOMES: Record<string, ErrorOutcome> = {
  PT400: { kind: "invalid_payment_target", message: "Payment request key is required." },
  PT401: { kind: "forbidden" },
  PT404: { kind: "not_found" },
  PT409: { kind: "invalid_fiscal_transition" },
  PT422: { kind: "invalid_payment_target" },
  PT423: { kind: "folio_locked" },
  PT431: { kind: "idempotency_conflict" },
};

// Accept ONLY an exact, controlled token — never parse an arbitrary human
// sentence. The RPCs raise the token as the entire message text.
function controlledToken(message: string | undefined): keyof typeof TOKEN_OUTCOMES | null {
  if (!message) return null;
  const trimmed = message.trim();
  return Object.prototype.hasOwnProperty.call(TOKEN_OUTCOMES, trimmed) ? (trimmed as keyof typeof TOKEN_OUTCOMES) : null;
}

function outcomeFromError(error: RpcError): PaymentTransactionOutcome {
  // 1. Stable controlled message token (most specific).
  const token = controlledToken(error?.message);
  if (token) return TOKEN_OUTCOMES[token];
  // 2. SQLSTATE fallback.
  const code = error?.code;
  if (code && Object.prototype.hasOwnProperty.call(SQLSTATE_OUTCOMES, code)) return SQLSTATE_OUTCOMES[code];
  // 3. Migration-unavailable detection (function/schema not deployed yet).
  if (code === "42883" || /create_pms_payment|schema cache/i.test(error?.message ?? "")) return { kind: "migration_unavailable" };
  // 4. Generic error fallback.
  return { kind: "error", message: error?.message };
}

export async function createPaymentTransaction(
  supabase: RpcClient,
  input: { hotelId: string; reservationId: string | null; invoiceId: string | null; type: "charge" | "refund"; method: "cash" | "card" | "bank_transfer" | "online"; amountCents: number; reference: string | null; notes: string | null; idempotencyKey: string },
): Promise<PaymentTransactionOutcome> {
  const client = supabase as unknown as { rpc: (fn: string, args: Record<string, unknown>) => Promise<{ data: Record<string, unknown> | null; error: RpcError }> };
  const { data, error } = await client.rpc("create_pms_payment", {
    p_hotel_id: input.hotelId, p_reservation_id: input.reservationId, p_invoice_id: input.invoiceId,
    p_type: input.type, p_method: input.method, p_amount_cents: input.amountCents,
    p_reference: input.reference, p_notes: input.notes, p_idempotency_key: input.idempotencyKey,
  });
  if (error || !data || typeof data.payment_id !== "string") return outcomeFromError(error);
  return { kind: "ok", paymentId: data.payment_id, created: data.created === true, idempotentReplay: data.idempotent_replay === true, fiscalStatus: String(data.fiscal_status), needsFiscalization: data.needs_fiscalization === true };
}

// Exposed for unit tests that prove tokens sharing one SQLSTATE map differently.
export function classifyPaymentError(error: RpcError): PaymentTransactionOutcome {
  return outcomeFromError(error);
}

// Fiscal-replay recovery policy (see server/actions/payments.ts).
//
// A cash payment under provider mode is recorded as `pending` inside the atomic
// RPC; the external provider is called AFTERWARDS. If the server crashes between
// recording and the provider call, the browser's retry hits create_pms_payment
// again with the same idempotency key and receives an *idempotent replay*
// (created=false) of the still-`pending` row — NOT a new payment.
//
// We must therefore resume provider orchestration whenever the payment still
// needs fiscalization, regardless of whether THIS call created it. Resuming is
// safe because the provider is always called with the row's stable
// fiscal_provider_request_key, so provider-side idempotency collapses duplicate
// attempts into one legal transaction. Keying only on `created` (the previous
// behavior) would strand a crashed-mid-fiscalization payment as permanently
// pending with no provider call.
export function shouldResumeFiscalization(outcome: { created: boolean; needsFiscalization: boolean }): boolean {
  return outcome.needsFiscalization;
}

export function paymentOutcomeMessage(outcome: ErrorOutcome) {
  switch (outcome.kind) {
    case "not_found": return "Payment target was not found.";
    case "forbidden": return "You are not allowed to record a payment for this hotel.";
    case "folio_locked": return "Folio is locked. Unlock it before recording payments.";
    case "cash_disabled": return "Cash is disabled.";
    case "invalid_payment_target": return outcome.message || "This payment cannot be recorded against the given target.";
    case "invoice_reservation_mismatch": return "Invoice and reservation do not belong to the same account.";
    case "idempotency_conflict": return "This payment request key was already used with different details.";
    case "invalid_fiscal_transition": return "This fiscalization step is not valid for the payment's current state.";
    case "migration_unavailable": return "Payment recording is temporarily unavailable. No payment was created.";
    default: return outcome.message || "Payment could not be recorded.";
  }
}
