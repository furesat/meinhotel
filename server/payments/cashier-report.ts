/* eslint-disable @typescript-eslint/no-explicit-any */
import "server-only";

// Loads one hotel-local day of payments (with the recording cashier) and the
// closings of that day. Shared by the front-cash page and the closing action,
// so the expected drawer is always recomputed on the server.

import { hotelDayWindow, type CashierPayment } from "@/lib/payments/cash-closing";

export type CashierPaymentRow = CashierPayment & {
  pos_check_id?: string | null;
  reservations?: { rooms?: { number?: string | null } | null; guests?: { first_name?: string | null; last_name?: string | null } | null } | null;
};

export type CashClosingRow = {
  id: string;
  cashier_user_id: string;
  currency: string;
  opening_float_cents: number;
  expected_cash_cents: number;
  counted_cash_cents: number;
  difference_cents: number;
  payment_count: number;
  note: string | null;
  created_at: string;
};

export async function loadCashierDay(supabase: any, hotel: { id: string; timezone: string }, date: string) {
  const window = hotelDayWindow(date, hotel.timezone);
  const base = (columns: string) =>
    supabase
      .from("payments")
      .select(columns)
      .eq("hotel_id", hotel.id)
      .gte("paid_at", window.start)
      .lt("paid_at", window.end)
      .order("paid_at", { ascending: false })
      .limit(5000);
  let result = await base("id, type, method, amount_cents, currency, paid_at, created_by, reservations(rooms(number), guests(first_name, last_name))");
  // Pre-hardening schemas have no created_by column: degrade to "unknown cashier".
  if (result.error && /created_by/.test(result.error.message ?? "")) {
    result = await base("id, type, method, amount_cents, currency, paid_at, reservations(rooms(number), guests(first_name, last_name))");
  }
  const payments = ((result.data ?? []) as any[]).map((p) => ({ ...p, created_by: p.created_by ?? null })) as CashierPaymentRow[];

  const closingsResult = await (supabase.from("cash_closings" as never) as any)
    .select("id, cashier_user_id, currency, opening_float_cents, expected_cash_cents, counted_cash_cents, difference_cents, payment_count, note, created_at")
    .eq("hotel_id", hotel.id)
    .eq("business_date", date)
    .order("created_at");
  return {
    payments,
    paymentsError: result.error ? String(result.error.message ?? "") : null,
    closings: (closingsResult.data ?? []) as CashClosingRow[],
    closingsAvailable: !closingsResult.error,
  };
}
