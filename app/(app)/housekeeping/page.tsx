import Link from "next/link";
import { NoHotelState } from "@/components/no-hotel-state";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { HousekeepingBadge, formatGuestName } from "@/components/front-office-utils";
import { getCurrentHotel, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getTranslations } from "@/lib/i18n";
import { updateRoomHousekeepingStatusAction } from "@/server/actions/rooms";
import { hotelToday, isDepartureToday, isInHouseOn, type FrontOfficeReservation, type FrontOfficeRoom } from "@/lib/front-office/metrics";
import { housekeepingStatuses, type HousekeepingStatus } from "@/types/domain";

type Params = { status?: string; error?: string };

export default async function HousekeepingPage({ searchParams }: { searchParams: Promise<Params> }) {
  const user = await requireUser();
  const hotel = await getCurrentHotel(user.id);
  const params = await searchParams;
  if (!hotel) return <NoHotelState />;
  const t = await getTranslations();
  const statusLabels = t.housekeepingStatus;
  const today = hotelToday(hotel.timezone);
  const supabase = await createClient();
  const [roomsResult, reservationsResult] = await Promise.all([
    supabase.from("rooms").select("id, number, floor, housekeeping_status, room_categories(id, name, code, max_occupancy)").eq("hotel_id", hotel.id).order("floor", { ascending: true, nullsFirst: false }).order("number"),
    supabase.from("reservations").select("id, room_id, primary_guest_id, status, check_in, check_out, adults, children, notes, rooms(id, number, housekeeping_status), guests(id, first_name, last_name, email, phone)").eq("hotel_id", hotel.id).lte("check_in", today).gte("check_out", today).in("status", ["confirmed", "checked_in"]),
  ]);
  const queryError = roomsResult.error ?? reservationsResult.error;
  const rooms = (roomsResult.data ?? []) as FrontOfficeRoom[];
  const reservations = (reservationsResult.data ?? []) as FrontOfficeReservation[];
  const stayByRoom = new Map<string, FrontOfficeReservation>();
  for (const reservation of reservations) if (!stayByRoom.has(reservation.room_id)) stayByRoom.set(reservation.room_id, reservation);

  const activeFilter = housekeepingStatuses.includes(params.status as HousekeepingStatus) ? (params.status as HousekeepingStatus) : null;
  const visibleRooms = activeFilter ? rooms.filter((room) => room.housekeeping_status === activeFilter) : rooms;
  const counts = Object.fromEntries(housekeepingStatuses.map((status) => [status, rooms.filter((room) => room.housekeeping_status === status).length])) as Record<HousekeepingStatus, number>;
  const departuresToday = reservations.filter((reservation) => isDepartureToday(reservation, today)).length;
  const stayovers = reservations.filter((reservation) => isInHouseOn(reservation, today) && !isDepartureToday(reservation, today)).length;

  return <div className="space-y-5">
    <header><p className="text-xs font-semibold uppercase tracking-[0.22em] text-blue-700">{t.housekeeping.eyebrow}</p><h1 className="text-2xl font-bold sm:text-3xl">{t.housekeeping.title}</h1><p className="text-muted-foreground">{t.housekeeping.subtitle}</p></header>
    {params.error ? <p className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{params.error}</p> : null}
    {queryError ? <p className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{t.housekeeping.loadError(queryError.message)}</p> : null}

    <div className="grid gap-3 sm:grid-cols-3 xl:grid-cols-6">
      {housekeepingStatuses.map((status) => <Link key={status} href={activeFilter === status ? "/housekeeping" : `/housekeeping?status=${status}`}><Card className={`transition hover:-translate-y-0.5 hover:shadow-soft ${activeFilter === status ? "ring-2 ring-blue-500" : ""}`}><CardContent className="pt-6"><HousekeepingBadge status={status} /><p className="mt-2 text-3xl font-bold">{counts[status]}</p></CardContent></Card></Link>)}
      <Card><CardContent className="pt-6"><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t.housekeeping.departuresToday}</p><p className="mt-2 text-3xl font-bold">{departuresToday}</p></CardContent></Card>
      <Card><CardContent className="pt-6"><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t.housekeeping.stayovers}</p><p className="mt-2 text-3xl font-bold">{stayovers}</p></CardContent></Card>
    </div>

    {activeFilter ? <div><Button asChild variant="secondary" size="sm" href="/housekeeping">{t.housekeeping.showAll}</Button></div> : null}

    {!rooms.length ? <Card><CardContent className="pt-6"><p className="text-sm text-muted-foreground">{t.housekeeping.noRooms} <Link className="underline" href="/rooms">{t.housekeeping.createRoomsFirst}</Link></p></CardContent></Card> : null}

    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
      {visibleRooms.map((room) => {
        const stay = stayByRoom.get(room.id);
        const departing = stay ? isDepartureToday(stay, today) : false;
        const occupied = stay ? isInHouseOn(stay, today) : false;
        return <Card key={room.id} className={room.housekeeping_status === "out_of_order" ? "border-rose-200" : undefined}><CardContent className="space-y-3 pt-6">
          <div className="flex items-start justify-between gap-2"><div><p className="text-xs uppercase tracking-wide text-muted-foreground">{room.room_categories?.code ?? room.room_categories?.name ?? "Room"}{room.floor ? ` · ${t.roomRack.floor(room.floor)}` : ""}</p><h2 className="text-3xl font-bold">{room.number}</h2></div><HousekeepingBadge status={room.housekeeping_status} /></div>
          <div className="flex flex-wrap gap-2 text-xs font-semibold">{departing ? <span className="rounded-full bg-amber-50 px-2.5 py-1 text-amber-800">{t.housekeeping.departureToday}</span> : null}{occupied && !departing ? <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-emerald-700">{t.housekeeping.stayover}</span> : null}{!occupied ? <span className="rounded-full bg-slate-100 px-2.5 py-1 text-slate-600">{t.housekeeping.vacant}</span> : null}</div>
          <p className="text-sm text-muted-foreground">{stay ? t.housekeeping.guest(formatGuestName(stay.guests)) : t.housekeeping.noInHouseGuest}</p>
          <form action={updateRoomHousekeepingStatusAction} className="grid grid-cols-[1fr_auto] gap-2"><input type="hidden" name="id" value={room.id} /><input type="hidden" name="hotel_id" value={hotel.id} /><select name="housekeeping_status" defaultValue={room.housekeeping_status} aria-label={t.housekeeping.statusFor(room.number)} className="h-10 rounded-xl border bg-white px-3 text-sm">{housekeepingStatuses.map((status) => <option key={status} value={status}>{statusLabels[status]}</option>)}</select><Button type="submit" variant="secondary">{t.common.update}</Button></form>
        </CardContent></Card>;
      })}
    </div>
    {activeFilter && !visibleRooms.length ? <p className="rounded-xl border bg-white p-6 text-sm text-muted-foreground">{t.housekeeping.noRoomsStatus(statusLabels[activeFilter])}</p> : null}
  </div>;
}
