/* eslint-disable @typescript-eslint/no-explicit-any */
"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getCurrentHotel, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";
import { getFiscalizationProvider, fiscalSettings } from "@/lib/fiscalization";
import type { FiscalizationPayment } from "@/lib/fiscalization/provider";
import { createPaymentTransaction, paymentOutcomeMessage, shouldResumeFiscalization } from "@/lib/payments/transactions";
import { paymentSchema } from "@/lib/validations/payments";
import { formString } from "@/server/actions/helpers";
import { buildErrorRedirect } from "@/lib/url/error-redirect";
import { requireHotelPermission } from "@/lib/auth/require-permission";
import { appErrorMessage, isAppError } from "@/lib/app-errors";
import type { HotelPermission } from "@/lib/auth/permissions";

function fail(path: string, msg: string): never { redirect(buildErrorRedirect(path, msg)); }

/** Role gate for payment actions; converts a denial into a safe redirect. */
async function authorizePayment(hotelId: string, permission: HotelPermission, errorPath: string) {
  try {
    await requireHotelPermission(hotelId, permission);
  } catch (error) {
    if (isAppError(error)) fail(errorPath, appErrorMessage(error.code));
    throw error;
  }
}
function revalidatePayments() { ["/payments", "/invoices", "/reservations", "/reception", "/front-cash", "/dashboard", "/room-rack"].forEach((p) => revalidatePath(p)); }

type FiscalPaymentRow = { id: string; hotel_id: string; type: "charge" | "refund"; method: "cash" | "card" | "bank_transfer" | "online"; amount_cents: number; currency: string; paid_at: string; reference: string | null; fiscal_status: string | null; fiscal_provider_request_key: string | null };
type ServiceRpc = { rpc: (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: { code?: string; message?: string } | null }> };

// SINGLE isolated cast for the payment fiscal-metadata read. The
// fiscal_provider_request_key / fiscal_status columns were added by migration
// 202607170005; the checked-in generated types (types/database.ts) still predate
// it, so a fully-typed `.select(...)` would not compile. Keeping the cast in one
// place means removing it is a one-line change once the owner runs
// `npm run supabase:types` to regenerate the types. Do NOT scatter this cast.
async function loadFiscalPaymentRow(
  supabase: Awaited<ReturnType<typeof createClient>>,
  paymentId: string,
  hotelId: string,
): Promise<FiscalPaymentRow | null> {
  const { data } = await (supabase as any)
    .from("payments")
    .select("id, hotel_id, type, method, amount_cents, currency, paid_at, reference, fiscal_status, fiscal_provider_request_key")
    .eq("id", paymentId)
    .eq("hotel_id", hotelId)
    .maybeSingle();
  return (data as FiscalPaymentRow | null) ?? null;
}

async function finalizeFiscalization(payment: FiscalPaymentRow, mode: "none" | "provider") {
  const service = createServiceClient() as unknown as ServiceRpc | null;
  if (!service) return { ok: false, message: "Payment was recorded, but fiscalization could not run because server fiscalization access is unavailable. The payment requires attention/retry." };
  const claim = await service.rpc("claim_pms_payment_fiscalization", { p_payment_id: payment.id });
  if (claim.error) return { ok: false, message: "Payment was recorded, but fiscalization could not be claimed. The payment requires attention/retry." };
  const claimed = claim.data as { claimed?: boolean } | null;
  if (!claimed?.claimed) return { ok: true };
  const provider = getFiscalizationProvider(mode);
  try {
    const input: FiscalizationPayment = {
      id: payment.id, providerRequestKey: payment.fiscal_provider_request_key ?? `payment:${payment.hotel_id}:${payment.id}`,
      type: payment.type, method: payment.method, amount_cents: payment.amount_cents, currency: payment.currency,
      paid_at: payment.paid_at, reference: payment.reference,
    };
    const result = payment.type === "refund" ? await provider.refundCashTransaction(input) : await provider.signCashTransaction(input);
    const final = await service.rpc("finalize_pms_payment_fiscalization", {
      p_payment_id: payment.id, p_status: result.status, p_receipt_id: result.receiptId,
      p_signature: result.signature, p_qr: result.qr, p_error: null,
    });
    if (final.error) return { ok: false, message: "Payment was recorded, but fiscalization could not be finalized. The payment requires attention/retry." };
    return { ok: result.status !== "failed", message: result.status === "failed" ? "Payment was recorded, but fiscalization failed. The payment requires attention/retry." : undefined };
  } catch (error) {
    const failed = await service.rpc("finalize_pms_payment_fiscalization", {
      p_payment_id: payment.id, p_status: "failed", p_receipt_id: null, p_signature: null, p_qr: null,
      p_error: error instanceof Error ? error.message : "Provider operation failed",
    });
    return { ok: false, message: failed.error ? "Payment was recorded, but fiscalization failed and could not be persisted. The payment requires attention/retry." : "Payment was recorded, but fiscalization failed. The payment requires attention/retry." };
  }
}

export async function recordPayment(formData: FormData) {
  const user = await requireUser(); const hotel = await getCurrentHotel(user.id); if (!hotel) fail("/payments", "Create a hotel first.");
  const returnTo = formString(formData, "return_to") || "/payments";
  const idempotencyKey = formString(formData, "idempotency_key");
  const parsed = paymentSchema.safeParse({ reservation_id: formString(formData, "reservation_id"), invoice_id: formString(formData, "invoice_id"), type: formString(formData, "type") || "charge", method: formString(formData, "method"), amount_cents: formString(formData, "amount_cents"), amount_display: formString(formData, "amount_display"), reference: formString(formData, "reference"), notes: formString(formData, "notes") });
  if (!idempotencyKey) fail(returnTo, "Payment request key is missing. Reload the form before submitting.");
  if (!parsed.success) fail(returnTo, parsed.error.issues[0]?.message ?? "Invalid payment.");
  // A refund is a payment of type "refund" — it needs payment.refund, which is
  // never granted to front_office. A normal charge needs payment.create.
  await authorizePayment(hotel.id, parsed.data.type === "refund" ? "payment.refund" : "payment.create", returnTo);
  const supabase = await createClient();
  const outcome = await createPaymentTransaction(supabase, { hotelId: hotel.id, reservationId: parsed.data.reservation_id, invoiceId: parsed.data.invoice_id, type: parsed.data.type, method: parsed.data.method, amountCents: parsed.data.amount_cents, reference: parsed.data.reference, notes: parsed.data.notes, idempotencyKey });
  if (outcome.kind !== "ok") fail(returnTo, paymentOutcomeMessage(outcome));
  // Resume provider orchestration whenever the payment still needs fiscalization
  // — including an idempotent replay of a payment left `pending` by a crash
  // between recording and the provider call. finalizeFiscalization always uses
  // the row's stable provider request key, so provider-side idempotency prevents
  // a duplicate legal transaction on retry. See shouldResumeFiscalization().
  if (shouldResumeFiscalization(outcome)) {
    const data = await loadFiscalPaymentRow(supabase, outcome.paymentId, hotel.id);
    if (!data) fail(returnTo, "Payment was recorded, but fiscalization could not load its immutable record. The payment requires attention/retry.");
    const fiscal = await finalizeFiscalization(data, fiscalSettings(hotel.settings).fiscalization_mode);
    revalidatePayments();
    if (!fiscal.ok) fail(returnTo, fiscal.message ?? "Payment was recorded, but fiscalization failed. The payment requires attention/retry.");
  }
  revalidatePayments(); redirect(returnTo);
}

export async function retryPaymentFiscalization(formData: FormData) {
  const user = await requireUser(); const hotel = await getCurrentHotel(user.id); if (!hotel) fail("/payments", "Create a hotel first.");
  const returnTo = formString(formData, "return_to") || "/payments"; const paymentId = formString(formData, "payment_id");
  await authorizePayment(hotel.id, "payment.create", returnTo);
  const supabase = await createClient();
  const data = await loadFiscalPaymentRow(supabase, paymentId, hotel.id);
  if (!data || data.method !== "cash" || !["pending", "failed"].includes(data.fiscal_status ?? "")) fail(returnTo, "This payment cannot be fiscalized again.");
  const fiscal = await finalizeFiscalization(data, fiscalSettings(hotel.settings).fiscalization_mode);
  revalidatePayments();
  if (!fiscal.ok) fail(returnTo, fiscal.message ?? "Payment was recorded, but fiscalization failed. The payment requires attention/retry.");
  redirect(returnTo);
}
