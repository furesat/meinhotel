/* eslint-disable @typescript-eslint/no-explicit-any */
"use server";

// Server-side reservation search for the Reservations Center ("Sunucuda ara").
// Receives the COMPLETE active search state (advanced AST + natural-language
// text + status/room/guest controls), validates everything against the shared
// whitelists, walks the hotel's candidates in bounded pages and evaluates the
// SAME pure predicate the client grid uses — before any truncation, so a match
// beyond the display slice is still counted. `exactTotal` is true only when
// every candidate page was evaluated; a capped walk is never presented as a
// complete result. No SQL or PostgREST syntax ever crosses the wire.

import { getCurrentHotel, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { hotelToday, dateNights } from "@/lib/front-office/metrics";
import {
  buildReservationFolioBalances,
  type ReservationBalanceEntry,
  type ReservationBalancePayment,
} from "@/lib/payments/folio";
import type { FilterableReservationRow } from "@/lib/front-office/reservation-filters";
import {
  buildSearchPredicate,
  runPagedReservationSearch,
  validateServerSearchInput,
  type ReservationServerSearchInput,
} from "@/lib/front-office/reservation-search-core";

const PAGE_SIZE = 1000;
const MAX_PAGES = 10; // 10k candidates per walk — beyond that the result is labelled inexact
const RESULT_LIMIT = 500;
const BALANCE_CHUNK = 400;

/** Search row: the shared filterable shape PLUS everything the grid, toolbar
 *  and command eligibility need — including the REAL room id. */
export type ReservationSearchRow = FilterableReservationRow & {
  roomId: string | null;
  lastName: string;
  warning: boolean;
};

export type ReservationSearchResult =
  | {
      ok: true;
      rows: ReservationSearchRow[];
      total: number;
      /** True only when every candidate page was evaluated. */
      exactTotal: boolean;
      /** True when more matches exist than the returned display slice. */
      hasMore: boolean;
    }
  | { ok: false; error: string };

export async function searchReservations(
  input: ReservationServerSearchInput,
): Promise<ReservationSearchResult> {
  try {
    const user = await requireUser();
    const hotel = await getCurrentHotel(user.id);
    if (!hotel) return { ok: false, error: "Önce bir otel oluşturun." };
    const valid = validateServerSearchInput(input);
    if (!valid.ok) return valid;
    const supabase = await createClient();
    const today = hotelToday(hotel.timezone);

    const { data: agencies } = await (supabase.from("agencies" as never) as any)
      .select("id, code, name")
      .eq("hotel_id", hotel.id);
    const agencyName = new Map<string, string>();
    for (const a of agencies ?? []) agencyName.set(a.id, a.name ?? a.code ?? "");

    const predicate = buildSearchPredicate(input, today);

    // Fetch one bounded candidate page and shape it COMPLETELY (incl. balances
    // for exactly that page's ids) before evaluation — never the whole hotel's
    // payment/folio history at once, never one query per reservation.
    const fetchPage = async (offset: number, limit: number): Promise<ReservationSearchRow[]> => {
      let query = (supabase.from("reservations") as any)
        .select(
          "id, room_id, status, check_in, check_out, adults, children, notes, created_at, folio_locked, agency_id, rooms(id, number, floor, housekeeping_status, room_categories(code, name)), guests(first_name, last_name, email, phone, nationality, vip, blacklist, internal_warning)",
        )
        .eq("hotel_id", hotel.id)
        .order("check_in", { ascending: false })
        .order("id", { ascending: true })
        .range(offset, offset + limit - 1);
      // Indexed pre-filter: the exact status control also narrows candidates.
      if (input.status) query = query.eq("status", input.status);
      const { data, error } = await query;
      if (error) throw new Error(error.code ?? "query_failed");

      const ids = (data ?? []).map((r: any) => r.id);
      const payments: ReservationBalancePayment[] = [];
      const folio: ReservationBalanceEntry[] = [];
      for (let i = 0; i < ids.length; i += BALANCE_CHUNK) {
        const slice = ids.slice(i, i + BALANCE_CHUNK);
        const [payRes, folioRes] = await Promise.all([
          supabase
            .from("payments")
            .select("reservation_id, type, amount_cents")
            .eq("hotel_id", hotel.id)
            .in("reservation_id", slice),
          (supabase.from("folio_entries" as never) as any)
            .select("reservation_id, entry_type, amount_cents")
            .eq("hotel_id", hotel.id)
            .in("reservation_id", slice),
        ]);
        payments.push(...((payRes.data ?? []) as ReservationBalancePayment[]));
        folio.push(...((folioRes.data ?? []) as ReservationBalanceEntry[]));
      }
      const balances = buildReservationFolioBalances(payments, folio);

      return (data ?? []).map((r: any): ReservationSearchRow => {
        const room = Array.isArray(r.rooms) ? r.rooms[0] : r.rooms;
        const cat = room ? (Array.isArray(room.room_categories) ? room.room_categories[0] : room.room_categories) : null;
        const g = Array.isArray(r.guests) ? r.guests[0] : r.guests;
        const guestName = `${g?.first_name ?? ""} ${g?.last_name ?? ""}`.trim() || g?.email || "Misafir";
        return {
          id: r.id,
          status: r.status,
          checkIn: r.check_in,
          checkOut: r.check_out,
          nights: dateNights(r.check_in, r.check_out),
          // The REAL assignment id — command eligibility (check-in, room
          // cleaning) must never be inferred from the display number.
          roomId: r.room_id ?? null,
          roomNumber: room ? String(room.number) : null,
          roomType: cat?.code ?? cat?.name ?? null,
          floor: room?.floor ?? null,
          hkStatus: room?.housekeeping_status ?? null,
          guest: guestName,
          lastName: g?.last_name ?? guestName,
          vip: Boolean(g?.vip),
          blacklist: Boolean(g?.blacklist),
          warning: Boolean(g?.internal_warning),
          hasNote: Boolean((r.notes && String(r.notes).trim()) || g?.internal_warning),
          adults: r.adults ?? 0,
          children: r.children ?? 0,
          balanceCents: balances[r.id]?.balance ?? 0,
          channel: r.agency_id ? `Acente · ${agencyName.get(r.agency_id) ?? "—"}` : "Direkt",
          email: g?.email ?? "",
          phone: g?.phone ?? "",
          createdAt: r.created_at ?? null,
          nationality: g?.nationality ?? null,
          folioLocked: Boolean(r.folio_locked),
        };
      });
    };

    const outcome = await runPagedReservationSearch({
      fetchPage,
      predicate,
      pageSize: PAGE_SIZE,
      maxPages: MAX_PAGES,
      resultLimit: RESULT_LIMIT,
    });
    return { ok: true, ...outcome };
  } catch (error) {
    console.error("pms:reservation-search-crashed", error);
    return { ok: false, error: "Arama başarısız oldu. Tekrar deneyin." };
  }
}
