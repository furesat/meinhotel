/* eslint-disable @typescript-eslint/no-explicit-any */
"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getCurrentHotel, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { folioChargeSchema, folioCorrectionSchema } from "@/lib/validations/folio";
import { actionError, formString, safeRedirectPath } from "@/server/actions/helpers";

async function currentHotel(errorPath: string) {
  const user = await requireUser();
  const hotel = await getCurrentHotel(user.id);
  if (!hotel) actionError(errorPath, "Create a hotel first.");
  return hotel;
}

function revalidateOps() {
  ["/reservations", "/payments", "/invoices", "/dashboard", "/room-rack", "/calendar"].forEach((p) => revalidatePath(p));
}

async function ensureReservation(hotelId: string, reservationId: string, errorPath: string) {
  const supabase = await createClient();
  const { data, error } = await supabase.from("reservations").select("id, folio_locked").eq("id", reservationId).eq("hotel_id", hotelId).maybeSingle();
  if (error) actionError(errorPath, error.message);
  if (!data) actionError(errorPath, "Reservation not found.");
  if ((data as { folio_locked?: boolean }).folio_locked) actionError(errorPath, "Folio is locked. Unlock it before posting new movements.");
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
  });
  if (!parsed.success) actionError(returnTo, parsed.error.issues[0]?.message ?? "Invalid charge.");
  await ensureReservation(hotel.id, parsed.data.reservation_id, returnTo);
  const { unit_price_display: _unitPriceDisplay, ...data } = parsed.data;
  void _unitPriceDisplay;
  const supabase = await createClient();
  const { error } = await (supabase.from("folio_entries" as never) as any).insert({ ...data, hotel_id: hotel.id, entry_type: "charge" });
  if (error) actionError(returnTo, error.message);
  revalidateOps();
  redirect(returnTo);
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
  });
  if (!parsed.success) actionError(returnTo, parsed.error.issues[0]?.message ?? "Invalid correction.");
  await ensureReservation(hotel.id, parsed.data.reservation_id, returnTo);
  const sign = parsed.data.entry_type === "transfer" || parsed.data.entry_type === "split" ? 1 : -1;
  const { amount_display: _amountDisplay, ...data } = parsed.data;
  void _amountDisplay;
  const supabase = await createClient();
  const { error } = await (supabase.from("folio_entries" as never) as any).insert({ ...data, amount_cents: sign * data.amount_cents, hotel_id: hotel.id, audit_note: `${data.entry_type} append-only correction` });
  if (error) actionError(returnTo, error.message);
  revalidateOps();
  redirect(returnTo);
}
