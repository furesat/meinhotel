/* eslint-disable @typescript-eslint/no-explicit-any */
"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getCurrentHotel, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { folioChargeSchema, folioChargeFromProductSchema, folioCorrectionSchema } from "@/lib/validations/folio";
import { actionError, formString, safeRedirectPath } from "@/server/actions/helpers";
import { toSafeErrorMessage } from "@/lib/app-errors";
import { getAppLanguage, type AppLanguage } from "@/lib/i18n";

const ui = {
  de: {
    noHotel: "Legen Sie zuerst ein Hotel an.",
    invalidCharge: "Die Foliobuchung ist ungültig. Prüfen Sie die Angaben und versuchen Sie es erneut.",
    invalidProductCharge: "Die Produktbuchung ist ungültig. Prüfen Sie Produkt und Menge.",
    invalidCorrection: "Die Foliokorrektur ist ungültig. Prüfen Sie Betrag, Quelle und Begründung.",
  },
  tr: {
    noHotel: "Önce bir otel oluşturun.",
    invalidCharge: "Folyo hareketi geçersiz. Bilgileri kontrol edip tekrar deneyin.",
    invalidProductCharge: "Ürün folyo hareketi geçersiz. Ürün ve miktarı kontrol edin.",
    invalidCorrection: "Folyo düzeltmesi geçersiz. Tutarı, kaynağı ve gerekçeyi kontrol edin.",
  },
  en: {
    noHotel: "Create a hotel first.",
    invalidCharge: "The folio charge is invalid. Check the details and try again.",
    invalidProductCharge: "The product charge is invalid. Check the product and quantity.",
    invalidCorrection: "The folio correction is invalid. Check the amount, source and reason.",
  },
} satisfies Record<AppLanguage, Record<string, string>>;

async function currentHotel(errorPath: string, lang: AppLanguage) {
  const user = await requireUser();
  const hotel = await getCurrentHotel(user.id);
  if (!hotel) actionError(errorPath, ui[lang].noHotel);
  return hotel;
}

function revalidateOps() {
  ["/reservations", "/payments", "/invoices", "/dashboard", "/room-rack", "/reception"].forEach((p) => revalidatePath(p));
}

export async function postFolioCharge(formData: FormData) {
  const lang = await getAppLanguage();
  const returnTo = safeRedirectPath(formString(formData, "return_to"), "/reservations");
  const hotel = await currentHotel(returnTo, lang);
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
  if (!parsed.success) actionError(returnTo, ui[lang].invalidCharge);
  const { unit_price_display: _unitPriceDisplay, idempotency_key, ...data } = parsed.data;
  void _unitPriceDisplay;
  const supabase = await createClient();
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
    p_idempotency_key: idempotency_key,
  });
  if (error) actionError(returnTo, toSafeErrorMessage(new Error(error.message ?? ""), lang));
  revalidateOps();
  redirect(returnTo);
}

async function productCharge(formData: FormData) {
  const lang = await getAppLanguage();
  const returnTo = safeRedirectPath(formString(formData, "return_to"), "/reservations");
  const hotel = await currentHotel(returnTo, lang);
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
  if (!parsed.success) return { ok: false as const, error: ui[lang].invalidProductCharge };
  const supabase = await createClient();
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
  if (error) return { ok: false as const, error: toSafeErrorMessage(new Error(error.message ?? ""), lang) };
  revalidateOps();
  return { ok: true as const };
}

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
  const lang = await getAppLanguage();
  const returnTo = safeRedirectPath(formString(formData, "return_to"), "/reservations");
  const hotel = await currentHotel(returnTo, lang);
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
  if (!parsed.success) actionError(returnTo, ui[lang].invalidCorrection);
  const { amount_display: _amountDisplay, idempotency_key, reason, ...data } = parsed.data;
  void _amountDisplay;
  const supabase = await createClient();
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
    p_reason: reason,
    p_idempotency_key: idempotency_key,
  });
  if (error) actionError(returnTo, toSafeErrorMessage(new Error(error.message ?? ""), lang));
  revalidateOps();
  redirect(returnTo);
}
