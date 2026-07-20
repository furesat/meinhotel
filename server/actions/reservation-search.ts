/* eslint-disable @typescript-eslint/no-explicit-any */
"use server";

// Server-side reservation search for the Reservations Center. Used when the
// page's capped list (2000 rows) may be incomplete: the client sends the typed
// filter AST, the server VALIDATES it against the whitelist, narrows with
// tenant-safe indexed pre-filters, evaluates the SAME pure filter engine over
// the candidates and returns shaped rows + the true match count. No SQL or
// PostgREST syntax ever crosses the wire.

import { getCurrentHotel, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { hotelToday, dateNights } from "@/lib/front-office/metrics";
import {
  buildReservationFolioBalances,
  type ReservationBalanceEntry,
  type ReservationBalancePayment,
} from "@/lib/payments/folio";
import {
  evaluateFilterGroup,
  isFilterGroup,
  validateFilterGroup,
  type FilterableReservationRow,
  type ReservationFilterGroup,
} from "@/lib/front-office/reservation-filters";

const CANDIDATE_LIMIT = 5000;
const RESULT_LIMIT = 500;
const CHUNK = 400;

export type ReservationSearchResult =
  | {
      ok: true;
      rows: FilterableReservationRow[];
      total: number;
      truncated: boolean;
    }
  | { ok: false; error: string };

/** Extract top-level AND date/status conditions usable as indexed pre-filters.
 *  Everything else is applied by the shared evaluator afterwards. */
function preFilters(group: ReservationFilterGroup): {
  status: string[] | null;
  checkInFrom: string | null;
  checkInTo: string | null;
} {
  let status: string[] | null = null;
  let checkInFrom: string | null = null;
  let checkInTo: string | null = null;
  if (group.combinator !== "and") return { status, checkInFrom, checkInTo };
  for (const node of group.conditions) {
    if (isFilterGroup(node) || node.disabled) continue;
    if (node.field === "status" && node.operator === "eq") status = [String(node.value)];
    if (node.field === "status" && node.operator === "in" && Array.isArray(node.value))
      status = node.value.map(String);
    if (node.field === "check_in") {
      if (node.operator === "on") {
        checkInFrom = String(node.value);
        checkInTo = String(node.value);
      }
      if (node.operator === "on_or_after" || node.operator === "after") checkInFrom = String(node.value);
      if (node.operator === "on_or_before" || node.operator === "before") checkInTo = String(node.value);
      if (node.operator === "between") {
        checkInFrom = String(node.value);
        checkInTo = String(node.valueTo);
      }
    }
  }
  return { status, checkInFrom, checkInTo };
}

export async function searchReservations(
  filter: ReservationFilterGroup,
): Promise<ReservationSearchResult> {
  try {
    const user = await requireUser();
    const hotel = await getCurrentHotel(user.id);
    if (!hotel) return { ok: false, error: "Önce bir otel oluşturun." };
    const errors = validateFilterGroup(filter);
    if (errors.length) return { ok: false, error: `Filtre geçersiz: ${errors[0].message}` };
    const supabase = await createClient();
    const today = hotelToday(hotel.timezone);

    let query = (supabase.from("reservations") as any)
      .select(
        "id, room_id, status, check_in, check_out, adults, children, notes, created_at, folio_locked, agency_id, rooms(id, number, floor, housekeeping_status, room_categories(code, name)), guests(first_name, last_name, email, phone, nationality, vip, blacklist, internal_warning)",
      )
      .eq("hotel_id", hotel.id)
      .order("check_in", { ascending: false })
      .limit(CANDIDATE_LIMIT);
    const pre = preFilters(filter);
    if (pre.status?.length) query = query.in("status", pre.status);
    if (pre.checkInFrom) query = query.gte("check_in", pre.checkInFrom);
    if (pre.checkInTo) query = query.lte("check_in", pre.checkInTo);
    const { data, error } = await query;
    if (error) {
      console.error("pms:reservation-search-failed", { code: error.code });
      return { ok: false, error: "Arama başarısız oldu. Tekrar deneyin." };
    }

    const { data: agencies } = await (supabase.from("agencies" as never) as any)
      .select("id, code, name")
      .eq("hotel_id", hotel.id);
    const agencyName = new Map<string, string>();
    for (const a of agencies ?? []) agencyName.set(a.id, a.name ?? a.code ?? "");

    // Balances only for the candidate set, chunked to keep .in() bounded.
    const ids = (data ?? []).map((r: any) => r.id);
    const payments: ReservationBalancePayment[] = [];
    const folio: ReservationBalanceEntry[] = [];
    for (let i = 0; i < ids.length; i += CHUNK) {
      const slice = ids.slice(i, i + CHUNK);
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

    const rows: FilterableReservationRow[] = (data ?? []).map((r: any) => {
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
        roomNumber: room ? String(room.number) : null,
        roomType: cat?.code ?? cat?.name ?? null,
        floor: room?.floor ?? null,
        hkStatus: room?.housekeeping_status ?? null,
        guest: guestName,
        vip: Boolean(g?.vip),
        blacklist: Boolean(g?.blacklist),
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

    const matched = rows.filter((row) => evaluateFilterGroup(row, filter, today));
    return {
      ok: true,
      rows: matched.slice(0, RESULT_LIMIT),
      total: matched.length,
      truncated: (data ?? []).length >= CANDIDATE_LIMIT || matched.length > RESULT_LIMIT,
    };
  } catch (error) {
    console.error("pms:reservation-search-crashed", error);
    return { ok: false, error: "Arama başarısız oldu. Tekrar deneyin." };
  }
}
