/* eslint-disable @typescript-eslint/no-explicit-any */
import "server-only";

// Night-audit data loader shared by the /night-audit screen (preview) and the
// run action. It only READS; `planNightAudit` (pure) decides what to do.

import { getHotelDay } from "@/lib/dates/hotel-day";
import { businessDateLagDays, resolveBusinessDate } from "@/lib/night-audit/business-date";
import { planNightAudit, type AuditReservation, type NightAuditPlan, type NightAuditStats } from "@/lib/night-audit/plan";
import { readNightAuditPolicy, type NightAuditPolicy } from "@/lib/night-audit/policy";
import { outOfOrderRoomIdsOn, type RoomBlock } from "@/lib/housekeeping/room-blocks";
import { fiscalSettings } from "@/lib/fiscalization";

export type NightAuditHistoryRow = {
  id: string;
  business_date: string;
  status: "running" | "completed";
  started_at: string;
  completed_at: string | null;
  summary: { stats?: NightAuditStats; results?: NightAuditResults } | null;
};

export type NightAuditResults = {
  noShows: number;
  cancellations: number;
  postedNights: number;
  postedCents: number;
  roomsMarked: number;
  extendedStays?: number;
  rolledArrivals?: number;
  failures: string[];
};

export type NightAuditContext = {
  /** False when the night_audits migration has not been applied yet. */
  available: boolean;
  calendarToday: string;
  businessDate: string;
  lagDays: number;
  policy: NightAuditPolicy;
  plan: NightAuditPlan;
  history: NightAuditHistoryRow[];
  /** A run for the business date that stopped half-way (safe to resume). */
  running: NightAuditHistoryRow | null;
};

type HotelLike = { id: string; timezone: string; currency: string; settings?: unknown };

export function isMissingNightAuditTable(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  if (error.code === "42P01" || error.code === "PGRST205") return true;
  return /night_audits/.test(error.message ?? "") && /does not exist|schema cache|could not find/i.test(error.message ?? "");
}

function guestName(row: any): string | null {
  const g = row?.guests;
  const name = `${g?.first_name ?? ""} ${g?.last_name ?? ""}`.trim();
  return name || null;
}

function toAuditReservation(row: any): AuditReservation {
  return {
    id: row.id,
    status: row.status,
    check_in: row.check_in,
    check_out: row.check_out,
    room_id: row.room_id ?? null,
    room_number: row.rooms?.number ?? null,
    guest_name: guestName(row),
    adults: row.adults ?? 0,
    children: row.children ?? 0,
  };
}

const RESERVATION_COLUMNS = "id, status, check_in, check_out, room_id, adults, children, rooms(number), guests(first_name, last_name)";

export async function loadNightAuditContext(supabase: any, hotel: HotelLike): Promise<NightAuditContext> {
  const calendarToday = getHotelDay(hotel.timezone);
  const policy = readNightAuditPolicy(hotel.settings);

  const { data: auditRows, error: auditError } = await supabase
    .from("night_audits" as never)
    .select("id, business_date, status, started_at, completed_at, summary")
    .eq("hotel_id", hotel.id)
    .order("business_date", { ascending: false })
    .limit(31);
  const available = !isMissingNightAuditTable(auditError);
  const history: NightAuditHistoryRow[] = auditError ? [] : ((auditRows ?? []) as NightAuditHistoryRow[]);
  const lastClosed = history.find((row) => row.status === "completed")?.business_date ?? null;
  const businessDate = resolveBusinessDate(lastClosed, calendarToday);
  const d = businessDate;

  const [openStays, departedToday, rooms, pos, blocks] = await Promise.all([
    // Everything still expected or in house up to the business date.
    supabase
      .from("reservations")
      .select(RESERVATION_COLUMNS)
      .eq("hotel_id", hotel.id)
      .in("status", ["confirmed", "checked_in"])
      .lte("check_in", d)
      .order("check_in")
      .limit(2000),
    // Stays that arrived or left on the business date (statistics only).
    supabase
      .from("reservations")
      .select(RESERVATION_COLUMNS)
      .eq("hotel_id", hotel.id)
      .eq("status", "checked_out")
      .or(`check_in.eq.${d},check_out.eq.${d}`)
      .limit(2000),
    supabase.from("rooms").select("id, number, housekeeping_status, is_active").eq("hotel_id", hotel.id),
    supabase.from("pos_checks").select("id", { count: "exact", head: true }).eq("hotel_id", hotel.id).eq("status", "open"),
    // Out-of-order periods covering the night (missing table → none).
    supabase
      .from("room_blocks" as never)
      .select("id, room_id, start_date, end_date, kind, reason, released_at")
      .eq("hotel_id", hotel.id)
      .is("released_at", null)
      .lte("start_date", d)
      .gt("end_date", d),
  ]);

  const reservations = [...(openStays.data ?? []), ...(departedToday.data ?? [])].map(toAuditReservation);
  const inHouseIds = reservations.filter((r) => r.status === "checked_in").map((r) => r.id);

  let nightPrices: any[] = [];
  if (inHouseIds.length) {
    const { data } = await supabase
      .from("reservation_night_prices" as never)
      .select("id, reservation_id, stay_date, final_cents, currency, posting_status")
      .eq("hotel_id", hotel.id)
      .in("reservation_id", inHouseIds)
      .lte("stay_date", d);
    nightPrices = (data ?? []).map((n: any) => ({ ...n, final_cents: Number(n.final_cents ?? 0) }));
  }

  // Legal folio balance of today's departures (deCheckoutFoliosControl only).
  let checkoutBalances: { reservationId: string; openCents: number }[] = [];
  if (policy.checkCheckoutFolios) {
    const departed = reservations.filter((r) => r.status === "checked_out" && r.check_out === d);
    checkoutBalances = await Promise.all(
      departed.map(async (r) => {
        const { data } = await supabase.rpc("calculate_reservation_balance" as never, { p_hotel_id: hotel.id, p_reservation_id: r.id } as never);
        return { reservationId: r.id, openCents: Number((data as { open_cents?: number } | null)?.open_cents ?? 0) };
      }),
    );
  }

  const plan = planNightAudit({
    businessDate: d,
    calendarToday,
    currency: hotel.currency,
    policy,
    reservations,
    nightPrices,
    rooms: rooms.data ?? [],
    openPosChecks: pos.error ? 0 : Number(pos.count ?? 0),
    checkoutBalances,
    blockedRoomIds: [...outOfOrderRoomIdsOn((blocks.data ?? []) as RoomBlock[], d)],
    // Cash / card are taken unless the hotel switched cash handling off.
    rksvReminders: fiscalSettings(hotel.settings).cash_handling_enabled,
  });

  return {
    available,
    calendarToday,
    businessDate,
    lagDays: businessDateLagDays(businessDate, calendarToday),
    policy,
    plan,
    history,
    running: history.find((row) => row.status === "running" && row.business_date === businessDate) ?? null,
  };
}
