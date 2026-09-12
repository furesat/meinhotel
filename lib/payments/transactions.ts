import type { SupabaseClient } from "@supabase/supabase-js";
import type { SupportedLocale } from "@/lib/localization/registry";

export type PaymentTransactionOutcome =
  | { kind: "ok"; paymentId: string; created: boolean; idempotentReplay: boolean; fiscalStatus: string; needsFiscalization: boolean }
  | { kind: "not_found" | "forbidden" | "folio_locked" | "cash_disabled" | "invalid_payment_target" | "invoice_reservation_mismatch" | "idempotency_conflict" | "invalid_fiscal_transition" | "migration_unavailable" | "error"; detail?: "idempotency_key_required" };

type ErrorOutcome = Exclude<PaymentTransactionOutcome, { kind: "ok" }>;
type RpcClient = Pick<SupabaseClient, "rpc">;
type RpcError = { code?: string; message?: string } | null;

// The RPCs raise stable controlled machine tokens. Never carry arbitrary driver
// messages into PaymentTransactionOutcome because outcomes are rendered to PMS users.
const TOKEN_OUTCOMES: Record<string, ErrorOutcome> = {
  payment_idempotency_key_required: { kind: "invalid_payment_target", detail: "idempotency_key_required" },
  payment_forbidden: { kind: "forbidden" },
  payment_not_found: { kind: "not_found" },
  folio_locked: { kind: "folio_locked" },
  cash_disabled: { kind: "cash_disabled" },
  invalid_payment_target: { kind: "invalid_payment_target" },
  invoice_reservation_mismatch: { kind: "invoice_reservation_mismatch" },
  payment_idempotency_conflict: { kind: "idempotency_conflict" },
  invalid_fiscal_transition: { kind: "invalid_fiscal_transition" },
};

const SQLSTATE_OUTCOMES: Record<string, ErrorOutcome> = {
  PT400: { kind: "invalid_payment_target", detail: "idempotency_key_required" },
  PT401: { kind: "forbidden" },
  PT404: { kind: "not_found" },
  PT409: { kind: "invalid_fiscal_transition" },
  PT422: { kind: "invalid_payment_target" },
  PT423: { kind: "folio_locked" },
  PT431: { kind: "idempotency_conflict" },
};

function controlledToken(message: string | undefined): keyof typeof TOKEN_OUTCOMES | null {
  if (!message) return null;
  const trimmed = message.trim();
  return Object.prototype.hasOwnProperty.call(TOKEN_OUTCOMES, trimmed) ? (trimmed as keyof typeof TOKEN_OUTCOMES) : null;
}

function outcomeFromError(error: RpcError): PaymentTransactionOutcome {
  const token = controlledToken(error?.message);
  if (token) return TOKEN_OUTCOMES[token];
  const code = error?.code;
  if (code && Object.prototype.hasOwnProperty.call(SQLSTATE_OUTCOMES, code)) return SQLSTATE_OUTCOMES[code];
  if (code === "42883" || /create_pms_payment|schema cache/i.test(error?.message ?? "")) return { kind: "migration_unavailable" };
  // Fail closed. Raw Postgres/PostgREST/provider text is never returned to UI code.
  return { kind: "error" };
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

export function classifyPaymentError(error: RpcError): PaymentTransactionOutcome {
  return outcomeFromError(error);
}

export function shouldResumeFiscalization(outcome: { created: boolean; needsFiscalization: boolean }): boolean {
  return outcome.needsFiscalization;
}

const messages: Record<SupportedLocale, Record<ErrorOutcome["kind"] | "idempotency_key_required", string>> = {
  de: {
    not_found: "Das Zahlungsziel wurde nicht gefunden.",
    forbidden: "Sie dürfen für dieses Hotel keine Zahlung erfassen.",
    folio_locked: "Das Folio ist gesperrt. Entsperren Sie es vor der Zahlungserfassung.",
    cash_disabled: "Barzahlung ist deaktiviert.",
    invalid_payment_target: "Die Zahlung kann nicht auf das angegebene Ziel gebucht werden.",
    invoice_reservation_mismatch: "Rechnung und Reservierung gehören nicht zum selben Konto.",
    idempotency_conflict: "Dieser Zahlungsschlüssel wurde bereits mit anderen Angaben verwendet.",
    invalid_fiscal_transition: "Dieser Fiskalisierungsschritt ist im aktuellen Zahlungsstatus nicht zulässig.",
    migration_unavailable: "Zahlungserfassung ist vorübergehend nicht verfügbar. Es wurde keine Zahlung angelegt.",
    error: "Die Zahlung konnte nicht erfasst werden.",
    idempotency_key_required: "Für die Zahlung ist ein Vorgangsschlüssel erforderlich. Laden Sie das Formular neu.",
  },
  tr: {
    not_found: "Ödeme hedefi bulunamadı.",
    forbidden: "Bu otel için ödeme kaydetme yetkiniz yok.",
    folio_locked: "Folyo kilitli. Ödeme kaydetmeden önce kilidi açın.",
    cash_disabled: "Nakit ödeme devre dışı.",
    invalid_payment_target: "Ödeme belirtilen hedefe kaydedilemiyor.",
    invoice_reservation_mismatch: "Fatura ve rezervasyon aynı hesaba ait değil.",
    idempotency_conflict: "Bu ödeme işlem anahtarı daha önce farklı bilgilerle kullanılmış.",
    invalid_fiscal_transition: "Bu fiskalizasyon adımı ödemenin mevcut durumu için geçerli değil.",
    migration_unavailable: "Ödeme kaydı geçici olarak kullanılamıyor. Ödeme oluşturulmadı.",
    error: "Ödeme kaydedilemedi.",
    idempotency_key_required: "Ödeme için işlem anahtarı gerekiyor. Formu yenileyip tekrar deneyin.",
  },
  en: {
    not_found: "The payment target was not found.",
    forbidden: "You are not allowed to record a payment for this hotel.",
    folio_locked: "The folio is locked. Unlock it before recording a payment.",
    cash_disabled: "Cash payments are disabled.",
    invalid_payment_target: "This payment cannot be recorded against the specified target.",
    invoice_reservation_mismatch: "The invoice and reservation do not belong to the same account.",
    idempotency_conflict: "This payment request key was already used with different details.",
    invalid_fiscal_transition: "This fiscalization step is not valid for the payment's current state.",
    migration_unavailable: "Payment recording is temporarily unavailable. No payment was created.",
    error: "The payment could not be recorded.",
    idempotency_key_required: "A payment request key is required. Reload the form and try again.",
  }, es: {
    not_found: "The payment target was not found.",
    forbidden: "You are not allowed to record a payment for this hotel.",
    folio_locked: "The folio is locked. Unlock it before recording a payment.",
    cash_disabled: "Cash payments are disabled.",
    invalid_payment_target: "This payment cannot be recorded against the specified target.",
    invoice_reservation_mismatch: "The invoice and reservation do not belong to the same account.",
    idempotency_conflict: "This payment request key was already used with different details.",
    invalid_fiscal_transition: "This fiscalization step is not valid for the payment's current state.",
    migration_unavailable: "Payment recording is temporarily unavailable. No payment was created.",
    error: "The payment could not be recorded.",
    idempotency_key_required: "A payment request key is required. Reload the form and try again.",
  } ,
, es: {
    not_found: "The payment target was not found.",
    forbidden: "You are not allowed to record a payment for this hotel.",
    folio_locked: "The folio is locked. Unlock it before recording a payment.",
    cash_disabled: "Cash payments are disabled.",
    invalid_payment_target: "This payment cannot be recorded against the specified target.",
    invoice_reservation_mismatch: "The invoice and reservation do not belong to the same account.",
    idempotency_conflict: "This payment request key was already used with different details.",
    invalid_fiscal_transition: "This fiscalization step is not valid for the payment's current state.",
    migration_unavailable: "Payment recording is temporarily unavailable. No payment was created.",
    error: "The payment could not be recorded.",
    idempotency_key_required: "A payment request key is required. Reload the form and try again.",
  } };

export function paymentOutcomeMessage(outcome: ErrorOutcome, locale: SupportedLocale = "en") {
  if (outcome.detail === "idempotency_key_required") return messages[locale].idempotency_key_required;
  return messages[locale][outcome.kind];
}
