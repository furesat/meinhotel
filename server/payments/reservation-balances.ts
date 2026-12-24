/* eslint-disable @typescript-eslint/no-explicit-any */
import "server-only";

import { fetchAllByIds } from "@/lib/supabase/fetch-all";
import type { ReservationBalanceEntry, ReservationBalancePayment } from "@/lib/payments/folio";

/** Every payment and folio entry of the given reservations, however many there are. */
export async function loadBalanceRows(supabase: any, hotelId: string, reservationIds: readonly string[]) {
  const [payments, entries] = await Promise.all([
    fetchAllByIds<ReservationBalancePayment>(reservationIds, (ids, from, to) =>
      supabase.from("payments").select("reservation_id, type, amount_cents").eq("hotel_id", hotelId).in("reservation_id", ids).order("id").range(from, to)),
    fetchAllByIds<ReservationBalanceEntry>(reservationIds, (ids, from, to) =>
      supabase.from("folio_entries").select("reservation_id, entry_type, amount_cents").eq("hotel_id", hotelId).in("reservation_id", ids).order("id").range(from, to)),
  ]);
  return { payments: payments.data, entries: entries.data, error: payments.error ?? entries.error };
}
