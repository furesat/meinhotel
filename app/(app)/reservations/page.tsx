import { getCurrentHotel, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getTranslations } from "@/lib/i18n";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ReservationCenter } from "@/components/front-office/reservations-table";
import { filterReservations, hotelToday, searchReservations, sortReservations, type FrontOfficeGuest, type FrontOfficeReservation, type ReservationFilter, type ReservationSort } from "@/lib/front-office/metrics";

type Params = { error?: string; q?: string; filter?: string; sort?: string; page?: string; selected?: string };
const PAGE_SIZE = 15;
const filters = new Set(["all", "arrivals", "departures", "in_house", "future", "checked_out", "cancelled", "no_show"]);
const sorts = new Set(["arrival", "departure", "guest", "room", "status", "created"]);

export default async function ReservationsPage({ searchParams }: { searchParams: Promise<Params> }) {
  const user = await requireUser();
  const hotel = await getCurrentHotel(user.id);
  const params = await searchParams;
  const t = await getTranslations();
  if (!hotel) return <Card><CardHeader><CardTitle>{t.noHotel.needHotelTitle}</CardTitle><CardDescription>{t.noHotel.needHotelBody}</CardDescription></CardHeader></Card>;

  const supabase = await createClient();
  const [roomsResult, guestsResult, reservationsResult] = await Promise.all([
    supabase.from("rooms").select("id, number, housekeeping_status").eq("hotel_id", hotel.id).order("number"),
    supabase.from("guests").select("id, first_name, last_name, email, phone").eq("hotel_id", hotel.id).order("last_name"),
    // Operational tool, not an archive: load the most recent/upcoming window and
    // re-sort in memory for display. Bounds the query instead of loading all history.
    supabase.from("reservations").select("id, room_id, primary_guest_id, status, check_in, check_out, adults, children, notes, rooms(id, number, housekeeping_status), guests(id, first_name, last_name, email, phone), reservation_guests(guest_id, guests(id, first_name, last_name, email, phone))").eq("hotel_id", hotel.id).order("check_in", { ascending: false }).limit(2000),
  ]);
  const queryError = roomsResult.error ?? guestsResult.error ?? reservationsResult.error;
  const rooms = roomsResult.data ?? [];
  const guests = (guestsResult.data ?? []) as FrontOfficeGuest[];
  const allReservations = (reservationsResult.data ?? []) as FrontOfficeReservation[];
  const today = hotelToday(hotel.timezone);
  const filter = (filters.has(params.filter ?? "") ? params.filter : "all") as ReservationFilter;
  const sort = (sorts.has(params.sort ?? "") ? params.sort : "arrival") as ReservationSort;
  const q = (params.q ?? "").trim();
  const filtered = sortReservations(searchReservations(filterReservations(allReservations, filter, today), q), sort);
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const page = Math.min(pageCount, Math.max(1, Number(params.page ?? 1) || 1));
  const reservations = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const create = params.selected === "new";
  const selected = create ? undefined : allReservations.find((reservation) => reservation.id === params.selected);

  return <div className="space-y-4"><header><p className="text-xs font-semibold uppercase tracking-[0.22em] text-blue-700">{t.reservations.eyebrow}</p><h1 className="text-2xl font-bold sm:text-3xl">{t.reservations.title}</h1></header>{params.error ? <p className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{params.error}</p> : null}{queryError ? <p className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{t.reservations.loadError(queryError.message)}</p> : null}<ReservationCenter reservations={reservations} rooms={rooms} guests={guests} filter={filter} sort={sort} q={q} page={page} pageCount={pageCount} total={filtered.length} selected={selected} create={create} t={t} /></div>;
}
