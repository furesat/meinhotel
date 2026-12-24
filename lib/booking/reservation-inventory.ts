/* eslint-disable @typescript-eslint/no-explicit-any */
// Shared inventory-consuming reservation loader for the Booking Engine and the
// Google ARI feed. Both features MUST count inventory the same way, so the fetch
// + mapping lives here once and feeds the pure builder in lib/google-hotels/ari.ts.
//
// A blocking reservation consumes exactly one inventory unit:
//   - via its assigned room's category when a physical room is set (room_id),
//   - via reservations.room_type_id when it is floating (room_id is null).
// The builder counts each reservation once (category branch wins over the
// room-type branch), so assigning a room later never double-counts.

import { fetchAllRows } from "@/lib/supabase/fetch-all";
import type { AriReservation } from "@/lib/google-hotels/ari";

/** Reservation statuses that consume future availability (mirror ari.ts). */
export const BLOCKING_RESERVATION_STATUSES = ["inquiry", "confirmed", "checked_in"] as const;

/**
 * Load open (blocking) reservations overlapping [checkIn, checkOut) for one
 * hotel, mapped to the ARI inventory shape. Resilient to the room_type_id
 * column not being migrated yet: on a missing-column error it retries without
 * it (a floating reservation then simply consumes nothing, as before).
 */
export async function fetchInventoryReservations(
  db: any,
  hotelId: string,
  checkIn: string,
  checkOut: string,
): Promise<AriReservation[]> {
  const filter = (q: any) =>
    q
      .eq("hotel_id", hotelId)
      .in("status", [...BLOCKING_RESERVATION_STATUSES])
      .lt("check_in", checkOut)
      .gt("check_out", checkIn);

  const read = (columns: string) =>
    fetchAllRows<any>((from, to) => filter(db.from("reservations").select(columns)).order("id").range(from, to));
  let res = await read("room_id, room_type_id, rooms(category_id), status, check_in, check_out");
  if (res.error && /room_type_id/i.test(res.error.message ?? "")) {
    res = await read("room_id, rooms(category_id), status, check_in, check_out");
  }
  // Unknown occupancy must never look like a free house.
  if (res.error) throw new Error("inventory_unavailable");

  return res.data.map((reservation) => ({
    roomCategoryId: (reservation.rooms?.category_id ?? null) as string | null,
    roomTypeId: (reservation.room_type_id ?? null) as string | null,
    checkIn: reservation.check_in as string,
    checkOut: reservation.check_out as string,
    status: reservation.status as string,
  }));
}
