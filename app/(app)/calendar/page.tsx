/* eslint-disable @typescript-eslint/no-explicit-any */
import Link from "next/link";
import { headers } from "next/headers";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { CalendarWorkspace } from "@/components/front-office/calendar";
import { NoHotelState } from "@/components/no-hotel-state";
import { getCurrentHotel, requireUser } from "@/lib/auth";
import { addDays, getDateRange, parseStartDate } from "@/lib/calendar/date-range";
import { createClient } from "@/lib/supabase/server";
import { getTranslations } from "@/lib/i18n";
import { hotelToday, normalizeDateInput, type FrontOfficeGuest, type FrontOfficeReservation, type FrontOfficeRoom } from "@/lib/front-office/metrics";

const DEFAULT_DAYS_IN_VIEW = 14;
const VALID_PERIODS = [3, 7, 14, 21, 31] as const;
type CalendarPageParams = { start?: string | string[]; view?: string | string[]; reservationId?: string; createRoomId?: string; createDate?: string; createCheckOut?: string; forecast?: string; group?: string; unassigned?: string; status?: string; find?: string; menu?: string };

export default async function CalendarPage({ searchParams }: { searchParams: Promise<CalendarPageParams> }) {
  const user = await requireUser();
  const hotel = await getCurrentHotel(user.id);
  const params = await searchParams;
  if (!hotel) return <NoHotelState />;

  const t = await getTranslations();
  const today = hotelToday(hotel.timezone);
  const ua = (await headers()).get("user-agent") ?? "";
  const daysInView = parseViewDays(params.view, /Mobile|iPhone|Android/i.test(ua) ? 7 : DEFAULT_DAYS_IN_VIEW);
  const visibleStart = parseStartDate(params.start, today);
  const visibleEnd = addDays(visibleStart, daysInView);
  const dates = getDateRange(visibleStart, daysInView);
  const supabase = await createClient();
  const [roomsResult, guestsResult, reservationsResult, paymentsResult, folioResult] = await Promise.all([
    supabase.from("rooms").select("id, number, floor, housekeeping_status, category_id, room_categories(id, name, code, max_occupancy, base_price_cents)").eq("hotel_id", hotel.id).order("floor", { ascending: true, nullsFirst: false }).order("number", { ascending: true }),
    supabase.from("guests").select("id, first_name, last_name, email, phone").eq("hotel_id", hotel.id).order("last_name"),
    supabase.from("reservations").select("id, room_id, primary_guest_id, status, check_in, check_out, adults, children, notes, rooms(id, number, housekeeping_status, room_categories(code, name)), guests(id, first_name, last_name, email, phone, nationality, vip, blacklist, internal_warning), reservation_guests(guest_id, guests(id, first_name, last_name, email, phone))").eq("hotel_id", hotel.id).lt("check_in", visibleEnd).gt("check_out", visibleStart).order("check_in", { ascending: true }),
    supabase.from("payments").select("reservation_id, type, method, amount_cents, paid_at").eq("hotel_id", hotel.id).gte("paid_at", `${visibleStart}T00:00:00`).lt("paid_at", `${visibleEnd}T00:00:00`),
    (supabase.from("folio_entries" as never) as any).select("reservation_id, entry_type, amount_cents, posting_date, department_id, revenue_code_id").eq("hotel_id", hotel.id).gte("posting_date", visibleStart).lt("posting_date", visibleEnd),
  ]);
  const queryError = roomsResult.error ?? guestsResult.error ?? reservationsResult.error ?? paymentsResult.error ?? folioResult.error;

  const rooms = (roomsResult.data ?? []) as FrontOfficeRoom[];
  const guests = (guestsResult.data ?? []) as FrontOfficeGuest[];
  const reservations = (reservationsResult.data ?? []) as FrontOfficeReservation[];
  const folioBalances = buildBalances((paymentsResult.data ?? []) as any[], (folioResult.data ?? []) as any[]);
  return <div className="space-y-4"><header><p className="text-xs font-semibold uppercase tracking-[0.22em] text-blue-700">{t.calendar.eyebrow}</p><h1 className="text-2xl font-bold sm:text-3xl">{t.calendar.title}</h1></header>{queryError ? <p className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{t.calendar.loadError(queryError.message)}</p> : null}{!rooms.length ? <Card className="shadow-soft"><CardHeader><CardTitle>{t.calendar.noRoomsTitle}</CardTitle><CardDescription>{t.calendar.noRoomsDesc}</CardDescription></CardHeader><CardContent><Button asChild><Link href="/rooms">{t.calendar.createRoomsFirst}</Link></Button></CardContent></Card> : <CalendarWorkspace rooms={rooms} guests={guests} reservations={reservations} dates={dates} today={today} visibleStart={visibleStart} visibleEnd={visibleEnd} daysInView={daysInView} selectedReservationId={params.reservationId} createRoomId={params.createRoomId} createDate={params.createDate ? normalizeDateInput(params.createDate, visibleStart) : undefined} createCheckOut={params.createCheckOut ? normalizeDateInput(params.createCheckOut, addDays(normalizeDateInput(params.createDate, visibleStart), 1)) : undefined} hotelId={hotel.id} currency={hotel.currency} folioBalances={folioBalances} query={params} t={t} />}</div>;
}

function parseViewDays(view: string | string[] | undefined, fallback: number) {
  const raw = Array.isArray(view) ? view[0] : view;
  const parsed = Number(raw ?? fallback);
  return (VALID_PERIODS as readonly number[]).includes(parsed) ? parsed : fallback;
}


function buildBalances(payments: { reservation_id: string | null; type: string; amount_cents: number }[], entries: { reservation_id: string | null; entry_type: string; amount_cents: number }[]) {
  const balances: Record<string, { paid: number; charges: number; refunds: number; balance: number }> = {};
  const ensure = (id: string) => (balances[id] ??= { paid: 0, charges: 0, refunds: 0, balance: 0 });
  for (const entry of entries) if (entry.reservation_id) {
    const row = ensure(entry.reservation_id);
    if (entry.entry_type === "charge") row.charges += entry.amount_cents;
    else if (entry.entry_type === "payment") row.paid += Math.abs(entry.amount_cents);
    else row.refunds += Math.abs(entry.amount_cents);
  }
  for (const payment of payments) if (payment.reservation_id) {
    const row = ensure(payment.reservation_id);
    if (payment.type === "charge") row.paid += payment.amount_cents; else row.refunds += payment.amount_cents;
  }
  for (const row of Object.values(balances)) row.balance = row.charges - row.paid + row.refunds;
  return balances;
}
