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
  if (!parsed.success) fail(returnTo, parsed.error.issues[0]?.message ?? "Invalid payment.");
  const settings = fiscalSettings(hotel!.settings); if (parsed.data!.method === "cash" && !settings.cash_handling_enabled) fail(returnTo, "Cash is disabled.");
  let fiscal_status: "not_required"|"not_fiscalized"|"pending"|"signed"|"failed" = "not_required"; let fiscal_receipt_id = null; let fiscal_signature = null;
  if (parsed.data!.method === "cash") { const provider = getFiscalizationProvider(settings.fiscalization_mode); const paymentForFiscalization: FiscalizationPayment = { ...parsed.data!, method: "cash" }; const r = parsed.data!.type === "refund" ? await provider.refundCashTransaction(paymentForFiscalization) : await provider.signCashTransaction(paymentForFiscalization); fiscal_status = r.status; fiscal_receipt_id = r.receiptId; fiscal_signature = r.signature; }
  const supabase = await createClient();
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
  const { amount_display, ...paymentData } = parsed.data!;
  void amount_display;
  const { error } = await supabase.from("payments").insert({ ...paymentData, hotel_id: hotel!.id, fiscal_status, fiscal_receipt_id, fiscal_signature });
  if (error) fail(returnTo, error.message);
  revalidatePayments(); redirect(returnTo);
}
