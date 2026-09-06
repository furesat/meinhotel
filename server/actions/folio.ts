/* eslint-disable @typescript-eslint/no-explicit-any */
"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getCurrentHotel, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { folioChargeSchema, folioChargeFromProductSchema, folioCorrectionSchema } from "@/lib/validations/folio";
import { actionError, formString, safeRedirectPath } from "@/server/actions/helpers";
import { toSafeErrorMessage } from "@/lib/app-errors";

async function currentHotel(errorPath: string) {
  const user = await requireUser();
  const hotel = await getCurrentHotel(user.id);
  if (!hotel) actionError(errorPath, "Create a hotel first.");
  return hotel;
}

function revalidateOps() {
  ["/reservations", "/payments", "/invoices", "/dashboard", "/room-rack", "/reception"].forEach((p) => revalidatePath(p));
}

export async function postFolioCharge(formData: FormData) {
  const returnTo = safeRedirectPath(formString(formData, "return_to"), "/reservations");
  const hotel = await currentHotel(returnTo);
  const parsed = folioChargeSchema.safeParse({
    reservation_id: formString(formData, "reservation_id"),
    department_id: formString(formData, "department_id"),
    revenue_code_id: formString(formData, "revenue_code_id"),
    product_id: formString(formData, "product_id"),
    description: formString(formData, "description"),
    quantity: formString(formData, "quantity") || "1",
    unit_price_gross_cents: formString(formData, "unit_price_gross_cents"),
    unit_price_display: formString(formData, "unit_price_display"),
    tax_rate_percent: formString(formData, "tax_rate_percent") || "0",
    posting_date: formString(formData, "posting_date"),
    target_window: formString(formData, "target_window"),
    target_guest_id: formString(formData, "target_guest_id"),
    notes: formString(formData, "notes"),
    idempotency_key: formString(formData, "idempotency_key"),
  });
  if (!parsed.success) actionError(returnTo, parsed.error.issues[0]?.message ?? "Invalid charge.");
  const { unit_price_display: _unitPriceDisplay, idempotency_key, ...data } = parsed.data;
  void _unitPriceDisplay;
  const supabase = await createClient();
  // Folio postings flow ONLY through the scoped transaction RPC (direct inserts
  // are denied). The RPC re-checks role, hotel scope and folio lock server-side.
  const { error } = await (supabase as any).rpc("create_folio_charge", {
    p_hotel_id: hotel.id,
    p_reservation_id: data.reservation_id,
    p_description: data.description,
    p_quantity: data.quantity,
    p_unit_price_gross_cents: data.unit_price_gross_cents,
    p_tax_rate_percent: data.tax_rate_percent,
    p_department_id: data.department_id || null,
    p_revenue_code_id: data.revenue_code_id || null,
    p_product_id: data.product_id || null,
    p_posting_date: data.posting_date || null,
    p_target_window: data.target_window || null,
    p_target_guest_id: data.target_guest_id || null,
    p_notes: data.notes || null,
    // Stable per-operation token from the form (created once, reused on retry) —
    // NOT a fresh UUID per invocation, so a lost-response retry is de-duplicated.
    p_idempotency_key: idempotency_key,
  });
  if (error) actionError(returnTo, toSafeErrorMessage(new Error(error.message ?? "")));
  revalidateOps();
  redirect(returnTo);
}

async function productCharge(formData: FormData) {
  const returnTo = safeRedirectPath(formString(formData, "return_to"), "/reservations");
  const hotel = await currentHotel(returnTo);
  const parsed = folioChargeFromProductSchema.safeParse({
    reservation_id: formString(formData, "reservation_id"),
    product_id: formString(formData, "product_id"),
    quantity: formString(formData, "quantity") || "1",
    posting_date: formString(formData, "posting_date"),
    target_window: formString(formData, "target_window"),
    target_guest_id: formString(formData, "target_guest_id"),
    source: formString(formData, "source") || undefined,
    external_ref: formString(formData, "external_ref"),
    idempotency_key: formString(formData, "idempotency_key"),
  });
  if (!parsed.success) return { ok: false as const, error: parsed.error.issues[0]?.message ?? "Invalid product charge." };
  const supabase = await createClient();
  // Price, tax and revenue routing are derived from the product INSIDE the RPC
  // (the client only picks a product + quantity) so the folio cannot be tampered
  // with. The RPC also re-checks role, hotel scope and folio lock.
  const { error } = await (supabase as any).rpc("create_product_folio_charge", {
    p_hotel_id: hotel.id,
    p_reservation_id: parsed.data.reservation_id,
    p_product_id: parsed.data.product_id,
    p_quantity: parsed.data.quantity,
    p_posting_date: parsed.data.posting_date || null,
    p_target_window: parsed.data.target_window || null,
    p_target_guest_id: parsed.data.target_guest_id || null,
    p_external_ref: parsed.data.external_ref || null,
    p_idempotency_key: parsed.data.idempotency_key,
  });
  if (error) return { ok: false as const, error: toSafeErrorMessage(new Error(error.message ?? "")) };
  revalidateOps();
  return { ok: true as const };
}

// Both presentations use the same schema, authenticated hotel and transaction RPC.
export async function postFolioChargeFromProduct(formData: FormData) {
  const result = await productCharge(formData);
  const returnTo = safeRedirectPath(formString(formData, "return_to"), "/reservations");
  if (!result.ok) actionError(returnTo, result.error);
  redirect(returnTo);
}

export async function postDeskProductCharge(formData: FormData) {
  return productCharge(formData);
}

export async function postFolioCorrection(formData: FormData) {
  const returnTo = safeRedirectPath(formString(formData, "return_to"), "/reservations");
  const hotel = await currentHotel(returnTo);
  const parsed = folioCorrectionSchema.safeParse({
    reservation_id: formString(formData, "reservation_id"),
    source_entry_id: formString(formData, "source_entry_id"),
    entry_type: formString(formData, "entry_type"),
    amount_cents: formString(formData, "amount_cents"),
    amount_display: formString(formData, "amount_display"),
    description: formString(formData, "description"),
    posting_date: formString(formData, "posting_date"),
    target_window: formString(formData, "target_window"),
    target_guest_id: formString(formData, "target_guest_id"),
    notes: formString(formData, "notes"),
    reason: formString(formData, "reason"),
    idempotency_key: formString(formData, "idempotency_key"),
  });
  if (!parsed.success) actionError(returnTo, parsed.error.issues[0]?.message ?? "Invalid correction.");
  const { amount_display: _amountDisplay, idempotency_key, reason, ...data } = parsed.data;
  void _amountDisplay;
  const supabase = await createClient();
  // Corrections are accounting-grade and flow only through the scoped RPC, which
  // applies the sign, requires a reason and writes an append-only compensating
  // entry (never mutating the source).
  const { error } = await (supabase as any).rpc("create_folio_correction", {
    p_hotel_id: hotel.id,
    p_reservation_id: data.reservation_id,
    p_source_entry_id: data.source_entry_id || null,
    p_correction_type: data.entry_type,
    p_amount_cents: data.amount_cents,
    p_description: data.description,
    p_posting_date: data.posting_date || null,
    p_target_window: data.target_window || null,
    p_target_guest_id: data.target_guest_id || null,
    p_notes: data.notes || null,
    // The exact user-entered reason — NO synthesized fallback. The DB independently
    // rejects a blank/short reason (folio_correction_reason_required).
    p_reason: reason,
    p_idempotency_key: idempotency_key,
  });
  if (error) actionError(returnTo, toSafeErrorMessage(new Error(error.message ?? "")));
  revalidateOps();
  redirect(returnTo);
}
