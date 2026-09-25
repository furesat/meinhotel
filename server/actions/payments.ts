/* eslint-disable @typescript-eslint/no-explicit-any */
"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getCurrentHotel, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";
import { getFiscalizationProvider, fiscalSettings } from "@/lib/fiscalization";
import { buildPaymentReceipt, isBarumsatz, readRksvSettings, rksvMissing } from "@/lib/fiscalization/rksv";
import { loadPaymentTaxBase } from "@/server/fiscalization/receipt-source";
import { getRksvStrings } from "@/lib/fiscalization/rksv-i18n";
import { createPaymentTransaction, paymentOutcomeMessage, shouldResumeFiscalization } from "@/lib/payments/transactions";
import { paymentSchema } from "@/lib/validations/payments";
import { formString } from "@/server/actions/helpers";
import { buildErrorRedirect } from "@/lib/url/error-redirect";
import { requireHotelPermission } from "@/lib/auth/require-permission";
import { appErrorMessage, isAppError } from "@/lib/app-errors";
import { getAppLanguage, type AppLanguage } from "@/lib/i18n";
import type { HotelPermission } from "@/lib/auth/permissions";

function fail(path: string, msg: string): never { redirect(buildErrorRedirect(path, msg)); }

const ui = {
  de: {
    noHotel: "Legen Sie zuerst ein Hotel an.",
    requestKey: "Für die Zahlung fehlt der Vorgangsschlüssel. Laden Sie das Formular neu.",
    invalidPayment: "Die Zahlungsdaten sind ungültig.",
    fiscalAccess: "Die Zahlung wurde erfasst, aber die Fiskalisierung konnte wegen fehlendem Serverzugriff nicht ausgeführt werden. Die Zahlung muss geprüft oder erneut verarbeitet werden.",
    fiscalClaim: "Die Zahlung wurde erfasst, aber die Fiskalisierung konnte nicht reserviert werden. Die Zahlung muss geprüft oder erneut verarbeitet werden.",
    fiscalFinalize: "Die Zahlung wurde erfasst, aber die Fiskalisierung konnte nicht abgeschlossen werden. Die Zahlung muss geprüft oder erneut verarbeitet werden.",
    fiscalFailed: "Die Zahlung wurde erfasst, aber die Fiskalisierung ist fehlgeschlagen. Die Zahlung muss geprüft oder erneut verarbeitet werden.",
    fiscalPersist: "Die Zahlung wurde erfasst, aber der Fiskalisierungsfehler konnte nicht gespeichert werden. Die Zahlung muss geprüft oder erneut verarbeitet werden.",
    fiscalLoad: "Die Zahlung wurde erfasst, aber ihr unveränderlicher Datensatz konnte für die Fiskalisierung nicht geladen werden. Die Zahlung muss geprüft oder erneut verarbeitet werden.",
    cannotRetry: "Diese Zahlung kann nicht erneut fiskalisiert werden.",
  },
  tr: {
    noHotel: "Önce bir otel oluşturun.",
    requestKey: "Ödeme için işlem anahtarı eksik. Formu yenileyip tekrar deneyin.",
    invalidPayment: "Ödeme bilgileri geçersiz.",
    fiscalAccess: "Ödeme kaydedildi ancak sunucu fiskalizasyon erişimi olmadığı için fiskalizasyon çalıştırılamadı. Ödeme kontrol edilmeli veya tekrar denenmelidir.",
    fiscalClaim: "Ödeme kaydedildi ancak fiskalizasyon işlemi rezerve edilemedi. Ödeme kontrol edilmeli veya tekrar denenmelidir.",
    fiscalFinalize: "Ödeme kaydedildi ancak fiskalizasyon tamamlanamadı. Ödeme kontrol edilmeli veya tekrar denenmelidir.",
    fiscalFailed: "Ödeme kaydedildi ancak fiskalizasyon başarısız oldu. Ödeme kontrol edilmeli veya tekrar denenmelidir.",
    fiscalPersist: "Ödeme kaydedildi ancak fiskalizasyon hatası kaydedilemedi. Ödeme kontrol edilmeli veya tekrar denenmelidir.",
    fiscalLoad: "Ödeme kaydedildi ancak fiskalizasyon için değişmez ödeme kaydı yüklenemedi. Ödeme kontrol edilmeli veya tekrar denenmelidir.",
    cannotRetry: "Bu ödeme için fiskalizasyon yeniden çalıştırılamaz.",
  },
  en: {
    noHotel: "Create a hotel first.",
    requestKey: "The payment request key is missing. Reload the form before submitting.",
    invalidPayment: "The payment details are invalid.",
    fiscalAccess: "The payment was recorded, but fiscalization could not run because server fiscalization access is unavailable. The payment requires attention or retry.",
    fiscalClaim: "The payment was recorded, but fiscalization could not be claimed. The payment requires attention or retry.",
    fiscalFinalize: "The payment was recorded, but fiscalization could not be finalized. The payment requires attention or retry.",
    fiscalFailed: "The payment was recorded, but fiscalization failed. The payment requires attention or retry.",
    fiscalPersist: "The payment was recorded, but the fiscalization failure could not be persisted. The payment requires attention or retry.",
    fiscalLoad: "The payment was recorded, but its immutable record could not be loaded for fiscalization. The payment requires attention or retry.",
    cannotRetry: "This payment cannot be fiscalized again.",
  },
} satisfies Record<AppLanguage, Record<string, string>>;

/** Role gate for payment actions; converts a denial into a locale-safe redirect. */
async function authorizePayment(hotelId: string, permission: HotelPermission, errorPath: string, lang: AppLanguage) {
  try {
    await requireHotelPermission(hotelId, permission);
  } catch (error) {
    if (isAppError(error)) fail(errorPath, appErrorMessage(error.code, lang));
    throw error;
  }
}
function revalidatePayments() { ["/payments", "/invoices", "/reservations", "/reception", "/front-cash", "/dashboard", "/room-rack"].forEach((p) => revalidatePath(p)); }

type FiscalPaymentRow = { id: string; hotel_id: string; type: "charge" | "refund"; method: "cash" | "card" | "bank_transfer" | "online"; amount_cents: number; currency: string; paid_at: string; reference: string | null; fiscal_status: string | null; fiscal_provider_request_key: string | null; invoice_id?: string | null; pos_check_id?: string | null };
type ServiceRpc = { rpc: (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: { code?: string; message?: string } | null }> };

async function loadFiscalPaymentRow(
  supabase: Awaited<ReturnType<typeof createClient>>,
  paymentId: string,
  hotelId: string,
): Promise<FiscalPaymentRow | null> {
  const { data } = await (supabase as any)
    .from("payments")
    .select("id, hotel_id, type, method, amount_cents, currency, paid_at, reference, fiscal_status, fiscal_provider_request_key, invoice_id, pos_check_id")
    .eq("id", paymentId)
    .eq("hotel_id", hotelId)
    .maybeSingle();
  return (data as FiscalPaymentRow | null) ?? null;
}

/**
 * Sign a cash/card payment through the configured provider. While the RKSV
 * setup is incomplete (no provider / credentials / Kassen-ID / registration)
 * or the VAT mix cannot be mapped to the RKSV buckets, the payment is NOT
 * claimed: it stays 'pending' and is signed later ("sign pending receipts"),
 * instead of being finalised as not_fiscalized with no way back.
 */
async function finalizeFiscalization(
  supabase: Awaited<ReturnType<typeof createClient>>,
  payment: FiscalPaymentRow,
  hotelSettings: unknown,
  lang: AppLanguage,
) {
  const t = ui[lang];
  if (!isBarumsatz(payment.method)) return { ok: true };
  const mode = fiscalSettings(hotelSettings).fiscalization_mode;
  const { data: status } = await (supabase as any).rpc("fiscal_provider_status", { p_hotel_id: payment.hotel_id });
  const rksv = readRksvSettings(hotelSettings, Boolean((status as { configured?: boolean } | null)?.configured));
  const { base, unmappedRates } = await loadPaymentTaxBase(supabase, payment);
  const baseTotal = Object.values(base).reduce((sum, v) => sum + v, 0);
  if (mode === "provider" && (rksvMissing(rksv, unmappedRates).length || baseTotal <= 0)) return { ok: true, deferred: true };
  const service = createServiceClient() as unknown as ServiceRpc | null;
  if (!service) return { ok: false, message: t.fiscalAccess };
  const claim = await service.rpc("claim_pms_payment_fiscalization", { p_payment_id: payment.id });
  if (claim.error) return { ok: false, message: t.fiscalClaim };
  const claimed = claim.data as { claimed?: boolean } | null;
  if (!claimed?.claimed) return { ok: true };
  const provider = getFiscalizationProvider(mode);
  try {
    const receipt = buildPaymentReceipt({
      paymentId: payment.id,
      type: payment.type,
      method: payment.method as "cash" | "card",
      amountCents: payment.amount_cents,
      paidAt: payment.paid_at,
      currency: payment.currency,
      cashRegisterId: rksv.cashRegisterId,
      base,
    });
    const result = await provider.signReceipt(receipt);
    const final = await service.rpc("finalize_pms_payment_fiscalization", {
      p_payment_id: payment.id, p_status: result.status, p_receipt_id: result.receiptId,
      p_signature: result.signature, p_qr: result.qr, p_error: null,
    });
    if (final.error) return { ok: false, message: t.fiscalFinalize };
    return { ok: result.status !== "failed", message: result.status === "failed" ? t.fiscalFailed : undefined };
  } catch (error) {
    const failed = await service.rpc("finalize_pms_payment_fiscalization", {
      p_payment_id: payment.id, p_status: "failed", p_receipt_id: null, p_signature: null, p_qr: null,
      p_error: error instanceof Error ? error.message : "Provider operation failed",
    });
    return { ok: false, message: failed.error ? t.fiscalPersist : t.fiscalFailed };
  }
}

export async function recordPayment(formData: FormData) {
  const lang = await getAppLanguage();
  const t = ui[lang];
  const user = await requireUser(); const hotel = await getCurrentHotel(user.id); if (!hotel) fail("/payments", t.noHotel);
  const returnTo = formString(formData, "return_to") || "/payments";
  const idempotencyKey = formString(formData, "idempotency_key");
  const parsed = paymentSchema.safeParse({ reservation_id: formString(formData, "reservation_id"), invoice_id: formString(formData, "invoice_id"), type: formString(formData, "type") || "charge", method: formString(formData, "method"), amount_cents: formString(formData, "amount_cents"), amount_display: formString(formData, "amount_display"), reference: formString(formData, "reference"), notes: formString(formData, "notes") });
  if (!idempotencyKey) fail(returnTo, t.requestKey);
  if (!parsed.success) fail(returnTo, t.invalidPayment);
  await authorizePayment(hotel.id, parsed.data.type === "refund" ? "payment.refund" : "payment.create", returnTo, lang);
  const supabase = await createClient();
  const outcome = await createPaymentTransaction(supabase, { hotelId: hotel.id, reservationId: parsed.data.reservation_id, invoiceId: parsed.data.invoice_id, type: parsed.data.type, method: parsed.data.method, amountCents: parsed.data.amount_cents, reference: parsed.data.reference, notes: parsed.data.notes, idempotencyKey });
  if (outcome.kind !== "ok") fail(returnTo, paymentOutcomeMessage(outcome, lang));
  if (shouldResumeFiscalization(outcome)) {
    const data = await loadFiscalPaymentRow(supabase, outcome.paymentId, hotel.id);
    if (!data) fail(returnTo, t.fiscalLoad);
    const fiscal = await finalizeFiscalization(supabase, data, hotel.settings, lang);
    revalidatePayments();
    if (!fiscal.ok) fail(returnTo, fiscal.message ?? t.fiscalFailed);
  }
  revalidatePayments(); redirect(returnTo);
}

export async function retryPaymentFiscalization(formData: FormData) {
  const lang = await getAppLanguage();
  const t = ui[lang];
  const user = await requireUser(); const hotel = await getCurrentHotel(user.id); if (!hotel) fail("/payments", t.noHotel);
  const returnTo = formString(formData, "return_to") || "/payments"; const paymentId = formString(formData, "payment_id");
  await authorizePayment(hotel.id, "payment.create", returnTo, lang);
  const supabase = await createClient();
  const data = await loadFiscalPaymentRow(supabase, paymentId, hotel.id);
  if (!data || !isBarumsatz(data.method) || !["pending", "failed"].includes(data.fiscal_status ?? "")) fail(returnTo, t.cannotRetry);
  const fiscal = await finalizeFiscalization(supabase, data, hotel.settings, lang);
  revalidatePayments();
  if (!fiscal.ok) fail(returnTo, fiscal.message ?? t.fiscalFailed);
  redirect(returnTo);
}

/**
 * Settings → RKSV "sign waiting receipts": once the provider is ready, sign
 * every cash/card payment that was recorded while the setup was incomplete
 * (fiscal_status pending) or whose signing failed. Oldest first, bounded.
 */
export async function signPendingReceipts() {
  const lang = await getAppLanguage();
  const t = ui[lang];
  const back = "/settings?section=operations";
  const user = await requireUser(); const hotel = await getCurrentHotel(user.id); if (!hotel) fail(back, t.noHotel);
  await authorizePayment(hotel.id, "cash.review", back, lang);
  const supabase = await createClient();
  const { data } = await (supabase as any)
    .from("payments")
    .select("id")
    .eq("hotel_id", hotel.id)
    .in("method", ["cash", "card"])
    .in("fiscal_status", ["pending", "failed"])
    .order("paid_at", { ascending: true })
    .limit(200);
  let processed = 0;
  for (const row of (data ?? []) as { id: string }[]) {
    const payment = await loadFiscalPaymentRow(supabase, row.id, hotel.id);
    if (!payment) continue;
    const result = await finalizeFiscalization(supabase, payment, hotel.settings, lang);
    if (result.ok && !("deferred" in result && result.deferred)) processed += 1;
  }
  revalidatePayments();
  revalidatePath("/settings");
  redirect(`${back}&message=${encodeURIComponent(getRksvStrings(lang).signed.replace("{n}", String(processed)))}`);
}
