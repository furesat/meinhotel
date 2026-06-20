import Link from "next/link";
import { NoHotelState } from "@/components/no-hotel-state";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { HousekeepingBadge, StatusBadge, formatGuestName } from "@/components/front-office-utils";
import { getCurrentHotel } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { calculateDashboard, hotelToday, type FrontOfficeReservation, type FrontOfficeRoom } from "@/lib/front-office/metrics";
import { getTranslations } from "@/lib/i18n";
import { housekeepingStatuses, type HousekeepingStatus, type ReservationStatus } from "@/types/domain";

export default async function DashboardPage() {
  const hotel = await getCurrentHotel();
  if (!hotel) return <NoHotelState />;
  const t = await getTranslations();
  const today = hotelToday(hotel.timezone);
  const supabase = await createClient();
  const [roomsResult, reservationsResult, guestsResult] = await Promise.all([
    supabase.from("rooms").select("id, number, floor, housekeeping_status, room_categories(id, name, code, max_occupancy)").eq("hotel_id", hotel.id).order("number"),
    supabase.from("reservations").select("id, room_id, primary_guest_id, status, check_in, check_out, adults, children, notes, rooms(id, number, housekeeping_status), guests(id, first_name, last_name, email, phone, vip, blacklist, internal_warning, date_of_birth)").eq("hotel_id", hotel.id).gte("check_out", today).order("check_in").limit(250),
    supabase.from("guests").select("id, first_name, last_name, email, date_of_birth").eq("hotel_id", hotel.id).not("date_of_birth", "is", null).limit(500),
  ]);
  const queryError = roomsResult.error ?? reservationsResult.error ?? guestsResult.error;
  const rooms = (roomsResult.data ?? []) as FrontOfficeRoom[];
  const reservations = (reservationsResult.data ?? []) as FrontOfficeReservation[];
  const metrics = calculateDashboard(rooms, reservations, today);
  const birthdayGuests = (guestsResult.data ?? []).filter((guest) => isBirthdayThisWeek(guest.date_of_birth, today));
  const housekeepingCounts = housekeepingStatuses.reduce<Record<HousekeepingStatus, number>>((counts, status) => {
    counts[status] = rooms.filter((room) => room.housekeeping_status === status).length;
    return counts;
  }, { clean: 0, dirty: 0, inspected: 0, out_of_order: 0 });
  const kpis = [
    { label: t.dashboard.arrivalsToday, value: metrics.arrivals.length, href: "/reservations?filter=arrivals" },
    { label: t.dashboard.departuresToday, value: metrics.departures.length, href: "/reservations?filter=departures" },
    { label: t.dashboard.inHouseGuests, value: metrics.inHouseGuestCount, href: "/reservations?filter=in_house" },
    { label: t.dashboard.availableRooms, value: metrics.availableRooms.length, href: "/room-rack" },
    { label: t.dashboard.dirtyRooms, value: metrics.dirtyRooms.length, href: "/room-rack?status=dirty" },
    { label: t.dashboard.outOfOrder, value: metrics.outOfOrderRooms.length, href: "/room-rack?status=out_of_order" },
  ];

  return (
    <div className="space-y-5">
      <header className="flex flex-col gap-3 xl:flex-row xl:items-end xl:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.22em] text-blue-700">{t.dashboard.eyebrow}</p>
          <h1 className="text-2xl font-bold sm:text-3xl">{t.dashboard.title}</h1>
          <p className="text-muted-foreground">{t.dashboard.subtitle(hotel.name)}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button asChild><Link href="/reservations?selected=new">{t.reservations.newReservation}</Link></Button>
          <Button asChild variant="secondary"><Link href="/room-rack">{t.dashboard.roomRack}</Link></Button>
          <Button asChild variant="secondary"><Link href="/calendar">{t.dashboard.openRoomPlan}</Link></Button>
          <Button asChild variant="secondary"><Link href="/dashboard/rates">Rates</Link></Button>
        </div>
      </header>
      {queryError ? <p className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{t.dashboard.loadError(queryError.message)}</p> : null}

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-6">
        {kpis.map((item) => (
          <Link key={item.label} href={item.href} className="rounded-2xl border bg-card p-3 transition hover:-translate-y-0.5 hover:shadow-soft focus:outline-none focus:ring-2 focus:ring-blue-600">
            <p className="text-[0.68rem] font-semibold uppercase tracking-wide text-muted-foreground">{item.label}</p>
            <p className="mt-1 text-2xl font-bold leading-none sm:text-3xl">{item.value}</p>
          </Link>
        ))}
      </div>

      <div className="grid gap-4 xl:grid-cols-[1fr_1fr]">
        <Card>
          <CardHeader><CardTitle>{t.dashboard.occupancyTonight}</CardTitle></CardHeader>
          <CardContent>
            <div className="h-4 overflow-hidden rounded-full bg-slate-100"><div className="h-full bg-blue-600" style={{ width: `${metrics.occupancyPercent}%` }} /></div>
            <p className="mt-3 text-3xl font-bold">{metrics.occupancyPercent}%</p>
            <p className="text-sm text-muted-foreground">{t.dashboard.occupiedOf(metrics.occupiedTonight.length, metrics.sellableRooms)}</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>{t.dashboard.statusTitle}</CardTitle><CardDescription>{t.dashboard.statusSubtitle}</CardDescription></CardHeader>
          <CardContent className="space-y-3">{Object.entries(metrics.statusCounts).filter(([, count]) => count > 0).map(([status, count]) => <div key={status} className="flex items-center justify-between border-b pb-2 last:border-b-0"><StatusBadge status={status as ReservationStatus} /><span className="font-semibold">{count}</span></div>)}</CardContent>
        </Card>
        <ReservationList title={t.dashboard.arrivalsToday} empty={t.dashboard.noArrivalsToday} reservations={metrics.arrivals} />
        <ReservationList title={t.dashboard.departuresToday} empty={t.dashboard.noDeparturesToday} reservations={metrics.departures} />
        <Card><CardHeader><CardTitle>{t.dashboard.upcomingArrivals}</CardTitle></CardHeader><CardContent className="space-y-2">{metrics.futureArrivals.slice(0, 8).map((reservation) => <ReservationLink key={reservation.id} reservation={reservation} />)}{!metrics.futureArrivals.length ? <p className="text-sm text-muted-foreground">{t.dashboard.noFutureArrivals}</p> : null}</CardContent></Card>
        <Card><CardHeader><CardTitle>{t.dashboard.birthdays}</CardTitle><CardDescription>{t.dashboard.birthdaysSubtitle}</CardDescription></CardHeader><CardContent className="space-y-2">{birthdayGuests.slice(0, 8).map((guest) => <Link key={guest.id} href={`/guests?selected=${guest.id}`} className="flex items-center justify-between rounded-xl border p-3 text-sm transition hover:bg-amber-50"><span>{formatGuestName(guest)}</span><span className="font-medium">{guest.date_of_birth?.slice(5)}</span></Link>)}{!birthdayGuests.length ? <p className="text-sm text-muted-foreground">{t.dashboard.noBirthdays}</p> : null}</CardContent></Card>
        <Card><CardHeader><CardTitle>{t.dashboard.housekeepingSummary}</CardTitle><CardDescription>{t.dashboard.housekeepingTotal(rooms.length)}</CardDescription></CardHeader><CardContent className="grid grid-cols-2 gap-3 text-sm">{housekeepingStatuses.map((status: HousekeepingStatus) => <Link key={status} href={`/room-rack?status=${status}`} className="rounded-xl border p-3 transition hover:bg-slate-50"><HousekeepingBadge status={status} /><p className="mt-2 text-2xl font-bold">{housekeepingCounts[status]}</p></Link>)}</CardContent></Card>
      </div>
    </div>
  );
}

function ReservationList({ title, empty, reservations }: { title: string; empty: string; reservations: FrontOfficeReservation[] }) {
  return <Card><CardHeader><CardTitle>{title}</CardTitle></CardHeader><CardContent className="space-y-2">{reservations.slice(0, 8).map((reservation) => <ReservationLink key={reservation.id} reservation={reservation} />)}{!reservations.length ? <p className="text-sm text-muted-foreground">{empty}</p> : null}</CardContent></Card>;
}

function ReservationLink({ reservation }: { reservation: FrontOfficeReservation }) {
  return <Link href={`/reservations?selected=${reservation.id}`} className="flex items-center justify-between gap-3 rounded-xl border p-3 text-sm transition hover:bg-blue-50 focus:outline-none focus:ring-2 focus:ring-blue-600"><span className="min-w-0 truncate">{reservation.check_in}–{reservation.check_out} · {reservation.rooms?.number ?? "—"} · {formatGuestName(reservation.guests)}</span><StatusBadge status={reservation.status} /></Link>;
}

function isBirthdayThisWeek(date: string | null, today: string) {
  if (!date) return false;
  const year = Number(today.slice(0, 4));
  const start = Date.parse(`${today}T00:00:00Z`);
  const birthday = Date.parse(`${year}-${date.slice(5)}T00:00:00Z`);
  const diff = Math.round((birthday - start) / 86400000);
  return diff >= 0 && diff <= 7;
}
