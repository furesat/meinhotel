import type { SupabaseClient } from "@supabase/supabase-js";

// Typed wrappers over the invoice/folio transaction RPCs (migration 202607170007):
// issue_invoice, create_credit_note, checkout_reservation, calculate_*_balance.
//
// Classification keys on the stable machine TOKEN first (RAISE MESSAGE) and only
// falls back to the SQLSTATE, because PT409 carries BOTH invalid_invoice_state
// AND invoice_already_issued. Human error sentences are never parsed.

export type InvoiceOutcomeKind =
  | "not_found"
  | "forbidden"
  | "invalid_invoice_state"
  | "invoice_already_issued"
  | "idempotency_conflict"
  | "snapshot_incomplete"
  | "checkout_balance_due"
  | "migration_unavailable"
  | "error";

export type InvoiceTransactionOutcome<T> =
  | ({ kind: "ok" } & T)
  | { kind: InvoiceOutcomeKind; message?: string; detail?: string };

type RpcClient = Pick<SupabaseClient, "rpc">;
type RpcError = { code?: string; message?: string; details?: string; detail?: string } | null;

const TOKEN_OUTCOMES: Record<string, InvoiceOutcomeKind> = {
  invoice_not_found: "not_found",
  invoice_forbidden: "forbidden",
  invalid_invoice_state: "invalid_invoice_state",
  invoice_already_issued: "invoice_already_issued",
  invoice_idempotency_conflict: "idempotency_conflict",
  invoice_snapshot_incomplete: "snapshot_incomplete",
  checkout_balance_due: "checkout_balance_due",
};

const SQLSTATE_OUTCOMES: Record<string, InvoiceOutcomeKind> = {
  PT404: "not_found",
  PT401: "forbidden",
  PT409: "invalid_invoice_state",
  PT431: "idempotency_conflict",
  PT422: "snapshot_incomplete",
  PT443: "checkout_balance_due",
};

function isMigrationUnavailable(error: RpcError): boolean {
  if (!error) return false;
  if (error.code === "42883" || error.code === "PGRST202") return true;
  const msg = error.message ?? "";
  if (/could not find the function|schema cache/i.test(msg)) return true;
  if (/function[^]*(?:issue_invoice|create_credit_note|checkout_reservation|calculate_(?:invoice|reservation)_balance)[^]*does not exist/i.test(msg)) return true;
  return false;
}

export function classifyInvoiceError(error: RpcError): { kind: InvoiceOutcomeKind; message?: string; detail?: string } {
  const detail = error?.details ?? error?.detail ?? undefined;
  const token = (error?.message ?? "").trim();
  if (Object.prototype.hasOwnProperty.call(TOKEN_OUTCOMES, token)) return { kind: TOKEN_OUTCOMES[token], detail };
  if (isMigrationUnavailable(error)) return { kind: "migration_unavailable" };
  const code = error?.code;
  if (code && Object.prototype.hasOwnProperty.call(SQLSTATE_OUTCOMES, code)) return { kind: SQLSTATE_OUTCOMES[code], detail };
  return { kind: "error", message: error?.message, detail };
}

type RawRpc = { rpc: (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: RpcError }> };

async function callRpc<T>(
  supabase: RpcClient,
  fn: string,
  args: Record<string, unknown>,
  map: (data: Record<string, unknown>) => T,
): Promise<InvoiceTransactionOutcome<T>> {
  const { data, error } = await (supabase as unknown as RawRpc).rpc(fn, args);
  if (error || data == null || typeof data !== "object") return classifyInvoiceError(error);
  return { kind: "ok", ...map(data as Record<string, unknown>) };
}

export type IssueInvoiceResult = { invoiceId: string; invoiceNumber: string | null; status: string; created: boolean; idempotentReplay: boolean };
export function issueInvoiceTransaction(supabase: RpcClient, input: { invoiceId: string; idempotencyKey: string }) {
  return callRpc(supabase, "issue_invoice", { p_invoice_id: input.invoiceId, p_idempotency_key: input.idempotencyKey }, (d) => ({
    invoiceId: String(d.invoice_id),
    invoiceNumber: d.invoice_number == null ? null : String(d.invoice_number),
    status: String(d.status),
    created: d.created === true,
    idempotentReplay: d.idempotent_replay === true,
  }) satisfies IssueInvoiceResult);
}

export type CreditNoteResult = { creditNoteId: string; invoiceNumber: string | null; originalInvoiceId: string; created: boolean; idempotentReplay: boolean };
export function createCreditNoteTransaction(supabase: RpcClient, input: { invoiceId: string; idempotencyKey: string }) {
  return callRpc(supabase, "create_credit_note", { p_invoice_id: input.invoiceId, p_idempotency_key: input.idempotencyKey }, (d) => ({
    creditNoteId: String(d.credit_note_id),
    invoiceNumber: d.invoice_number == null ? null : String(d.invoice_number),
    originalInvoiceId: String(d.original_invoice_id),
    created: d.created === true,
    idempotentReplay: d.idempotent_replay === true,
  }) satisfies CreditNoteResult);
}

export type CheckoutResult = { reservationId: string; status: string; openCents: number };
export function checkoutReservationTransaction(supabase: RpcClient, input: { hotelId: string; reservationId: string; allowBalanceDue: boolean; overrideReason?: string | null }) {
  return callRpc(supabase, "checkout_reservation", { p_hotel_id: input.hotelId, p_reservation_id: input.reservationId, p_allow_balance_due: input.allowBalanceDue, p_override_reason: input.overrideReason ?? null }, (d) => ({
    reservationId: String(d.reservation_id),
    status: String(d.status),
    openCents: Number(d.open_cents ?? 0),
  }) satisfies CheckoutResult);
}

export type InvoiceBalance = { invoiceId: string; currency: string; status: string; grossCents: number; paidCents: number; creditedCents: number; openCents: number };
export function readInvoiceBalanceTransaction(supabase: RpcClient, invoiceId: string) {
  return callRpc(supabase, "calculate_invoice_balance", { p_invoice_id: invoiceId }, (d) => ({
    invoiceId: String(d.invoice_id),
    currency: String(d.currency),
    status: String(d.status),
    grossCents: Number(d.gross_cents ?? 0),
    paidCents: Number(d.paid_cents ?? 0),
    creditedCents: Number(d.credited_cents ?? 0),
    openCents: Number(d.open_cents ?? 0),
  }) satisfies InvoiceBalance);
}

export function invoiceOutcomeMessage(outcome: { kind: InvoiceOutcomeKind; message?: string; detail?: string }): string {
  switch (outcome.kind) {
    case "not_found": return "Invoice or reservation was not found.";
    case "forbidden": return "You are not allowed to act on this hotel's invoices.";
    case "invalid_invoice_state": return "This invoice is not in a state that allows this operation.";
    case "invoice_already_issued": return "This invoice has already been issued.";
    case "idempotency_conflict": return "This request key was already used with different invoice content.";
    case "snapshot_incomplete": return "A recipient name is required before the invoice can be issued.";
    case "checkout_balance_due": return "Checkout is blocked: the folio still has an open balance.";
    case "migration_unavailable": return "Invoice transaction infrastructure is unavailable. Apply the latest database migration.";
    default: return outcome.message || "The invoice operation could not be completed.";
  }
}
