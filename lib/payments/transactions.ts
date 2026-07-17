import type { SupabaseClient } from "@supabase/supabase-js";

export type PaymentTransactionOutcome =
  | { kind: "ok"; paymentId: string; created: boolean; idempotentReplay: boolean; fiscalStatus: string; needsFiscalization: boolean }
  | { kind: "not_found" | "forbidden" | "folio_locked" | "cash_disabled" | "invalid_payment_target" | "invoice_reservation_mismatch" | "idempotency_conflict" | "invalid_fiscal_transition" | "migration_unavailable" | "error"; message?: string };

type RpcClient = Pick<SupabaseClient, "rpc">;
type RpcError = { code?: string; message?: string } | null;

function outcomeFromError(error: RpcError): PaymentTransactionOutcome {
  const code = error?.code;
  const message = error?.message;
  if (code === "PT404") return { kind: "not_found" };
  if (code === "PT401") return { kind: "forbidden" };
  if (code === "PT423") return { kind: "folio_locked" };
  if (code === "PT431") return { kind: "idempotency_conflict" };
  if (code === "PT409") return { kind: "invalid_fiscal_transition" };
  if (code === "PT422") return { kind: "invalid_payment_target" };
  if (code === "42883" || /create_pms_payment|schema cache/i.test(message ?? "")) return { kind: "migration_unavailable" };
  return { kind: "error", message };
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

export function paymentOutcomeMessage(outcome: Exclude<PaymentTransactionOutcome, { kind: "ok" }>) {
  switch (outcome.kind) {
    case "not_found": return "Payment target was not found.";
    case "forbidden": return "You are not allowed to record a payment for this hotel.";
    case "folio_locked": return "Folio is locked. Unlock it before recording payments.";
    case "cash_disabled": return "Cash is disabled.";
    case "invoice_reservation_mismatch": return "Invoice and reservation do not belong to the same account.";
    case "idempotency_conflict": return "This payment request key was already used with different details.";
    case "migration_unavailable": return "Payment recording is temporarily unavailable. No payment was created.";
    default: return outcome.message || "Payment could not be recorded.";
  }
}
