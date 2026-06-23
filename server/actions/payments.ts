"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getCurrentHotel, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getFiscalizationProvider, fiscalSettings } from "@/lib/fiscalization";
import type { FiscalizationPayment } from "@/lib/fiscalization/provider";
import { paymentSchema } from "@/lib/validations/payments";
import { formString } from "@/server/actions/helpers";
import { buildErrorRedirect } from "@/lib/url/error-redirect";

function fail(path: string, msg: string): never { redirect(buildErrorRedirect(path, msg)); }
function revalidatePayments() { ["/payments","/invoices","/reservations","/dashboard","/room-rack"].forEach((p) => revalidatePath(p)); }
export async function recordPayment(formData: FormData) {
  const user = await requireUser(); const hotel = await getCurrentHotel(user.id); if (!hotel) fail("/payments", "Create a hotel first.");
  const parsed = paymentSchema.safeParse({ reservation_id: formString(formData,"reservation_id"), invoice_id: formString(formData,"invoice_id"), type: formString(formData,"type") || "charge", method: formString(formData,"method"), amount_cents: formString(formData,"amount_cents"), amount_display: formString(formData,"amount_display"), currency: formString(formData,"currency") || hotel!.currency, reference: formString(formData,"reference"), notes: formString(formData,"notes") });
  const returnTo = formString(formData,"return_to") || "/payments";
  const idempotencyKey = formString(formData,"idempotency_key") || null;
  if (!parsed.success) fail(returnTo, parsed.error.issues[0]?.message ?? "Invalid payment.");
  const supabase = await createClient();
  // Idempotency: if this exact form submit already produced a payment (double
  // click / retry / re-POST), do not sign or insert a second one — just return.
  if (idempotencyKey) {
    const { data: existing } = await supabase.from("payments").select("id").eq("hotel_id", hotel!.id).eq("idempotency_key", idempotencyKey).maybeSingle();
    if (existing) { revalidatePayments(); redirect(returnTo); }
  }
  const settings = fiscalSettings(hotel!.settings); if (parsed.data!.method === "cash" && !settings.cash_handling_enabled) fail(returnTo, "Cash is disabled.");
  if (parsed.data!.reservation_id) {
    const { data: reservation, error: reservationError } = await supabase
      .from("reservations")
      .select("id, folio_locked")
      .eq("id", parsed.data!.reservation_id)
      .eq("hotel_id", hotel!.id)
      .maybeSingle();
    if (reservationError) fail(returnTo, reservationError.message);
    if (!reservation) fail(returnTo, "Reservation not found.");
    if (reservation.folio_locked) fail(returnTo, "Folio is locked. Unlock it before recording payments.");
  }
  const isCash = parsed.data!.method === "cash";
  const { amount_display, ...paymentData } = parsed.data!;
  void amount_display;
  // Insert FIRST to win the idempotency lock, then run external fiscalization.
  // Doing the cash-register signing before the insert would let two concurrent
  // requests that both pass the existence check sign twice — a tax-compliance
  // bug — even though only one row would ultimately persist. Cash rows start as
  // "pending" and are finalised after signing.
  const { data: inserted, error } = await supabase
    .from("payments")
    .insert({ ...paymentData, hotel_id: hotel!.id, idempotency_key: idempotencyKey, fiscal_status: isCash ? "pending" : "not_required" })
    .select("id")
    .single();
  // A unique-violation on the idempotency key means a concurrent submit won the
  // race and already recorded this payment — treat it as success, not an error.
  if (error) { if (idempotencyKey && (error.code === "23505" || /idempotency/i.test(error.message))) { revalidatePayments(); redirect(returnTo); } fail(returnTo, error.message); }
  if (isCash && inserted) {
    try {
      const provider = getFiscalizationProvider(settings.fiscalization_mode);
      const paymentForFiscalization: FiscalizationPayment = { ...parsed.data!, method: "cash" };
      const r = parsed.data!.type === "refund" ? await provider.refundCashTransaction(paymentForFiscalization) : await provider.signCashTransaction(paymentForFiscalization);
      await supabase.from("payments").update({ fiscal_status: r.status, fiscal_receipt_id: r.receiptId, fiscal_signature: r.signature }).eq("id", inserted.id).eq("hotel_id", hotel!.id);
    } catch (fiscalError) {
      await supabase.from("payments").update({ fiscal_status: "failed" }).eq("id", inserted.id).eq("hotel_id", hotel!.id);
      fail(returnTo, "Payment recorded, but fiscalization failed: " + (fiscalError instanceof Error ? fiscalError.message : "unknown error"));
    }
  }
  revalidatePayments(); redirect(returnTo);
}
