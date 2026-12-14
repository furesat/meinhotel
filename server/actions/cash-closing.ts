/* eslint-disable @typescript-eslint/no-explicit-any */
"use server";

// Close one's own cash drawer for a day and currency. The expected cash is
// recomputed here from the payments table — the browser only sends the float
// and the counted amount.

import { revalidatePath } from "next/cache";
import { getCurrentHotel, requireUser } from "@/lib/auth";
import { requireHotelPermission } from "@/lib/auth/require-permission";
import { appErrorMessage, isAppError } from "@/lib/app-errors";
import { hotelToday } from "@/lib/front-office/metrics";
import { getAppLanguage } from "@/lib/i18n";
import { formatMoneyCents } from "@/lib/invoices/money";
import { closingDifference, parseMoneyInput, summarizeByCashier } from "@/lib/payments/cash-closing";
import { cashClosingStrings } from "@/lib/payments/cash-closing-i18n";
import { createClient } from "@/lib/supabase/server";
import { actionError, actionNotice, formString } from "@/server/actions/helpers";
import { loadCashierDay } from "@/server/payments/cashier-report";

export async function closeCashDrawer(formData: FormData) {
  const user = await requireUser();
  const hotel = await getCurrentHotel(user.id);
  const t = cashClosingStrings[await getAppLanguage()];
  const date = formString(formData, "business_date");
  const returnTo = `/front-cash?date=${/^\d{4}-\d{2}-\d{2}$/.test(date) ? date : ""}`;
  if (!hotel) actionError(returnTo, "Create a hotel first.");
  try {
    await requireHotelPermission(hotel.id, "cash.close");
  } catch (error) {
    if (isAppError(error)) actionError(returnTo, appErrorMessage(error.code));
    throw error;
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date > hotelToday(hotel.timezone)) actionError(returnTo, t.errors.futureDate);
  const currency = formString(formData, "currency").toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency)) actionError(returnTo, t.errors.amount);
  const openingFloat = parseMoneyInput(formString(formData, "opening_float") || "0");
  const counted = parseMoneyInput(formString(formData, "counted_cash"));
  if (openingFloat === null || counted === null || openingFloat < 0 || counted < 0) actionError(returnTo, t.errors.amount);

  const supabase = await createClient();
  const day = await loadCashierDay(supabase, hotel, date);
  if (day.paymentsError || !day.closingsAvailable) actionError(returnTo, t.errors.unavailable);
  const mine = summarizeByCashier(day.payments).find((c) => c.cashierId === user.id);
  const totals = mine?.currencies.find((c) => c.currency === currency);
  const expectedCash = totals?.cashNetCents ?? 0;
  const { differenceCents } = closingDifference({ openingFloatCents: openingFloat, expectedCashNetCents: expectedCash, countedCashCents: counted });

  const { error } = await (supabase.from("cash_closings" as never) as any).insert({
    hotel_id: hotel.id,
    business_date: date,
    cashier_user_id: user.id,
    currency,
    opening_float_cents: openingFloat,
    expected_cash_cents: expectedCash,
    counted_cash_cents: counted,
    difference_cents: differenceCents,
    totals: totals?.byMethod ?? {},
    payment_count: day.payments.filter((p) => p.created_by === user.id && p.currency === currency).length,
    note: formString(formData, "note").trim().slice(0, 500) || null,
  });
  if (error) actionError(returnTo, error.code === "23505" ? t.errors.alreadyClosed : t.errors.saveFailed);
  revalidatePath("/front-cash");
  actionNotice(returnTo, t.notice.replace("{diff}", formatMoneyCents(differenceCents, currency)));
}
