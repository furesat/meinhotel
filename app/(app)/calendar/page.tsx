import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { NoHotelState } from "@/components/no-hotel-state";
import { getCurrentHotel, requireUser } from "@/lib/auth";
import { clampReservationToRange, addDays, formatDateHeader, formatRangeDate, getDateRange, parseStartDate, todayInServerTimezone } from "@/lib/calendar/date-range";
import { getTodayInTimeZone } from "@/lib/dates";
import { createClient } from "@/lib/supabase/server";
import { cn } from "@/lib/utils";
import type { CalendarReservation, CalendarRoom, HousekeepingStatus, ReservationStatus } from "@/types/domain";

const DEFAULT_DAYS_IN_VIEW = 14;
const DATE_COLUMN_WIDTH_REM = 7;

type CalendarPageParams = { start?: string | string[]; view?: string | string[] };
export default async function CalendarPage({ searchParams }: { searchParams: Promise<CalendarPageParams> }) {
  const user = await requireUser();
  const hotel = await getCurrentHotel(user.id);
  const params = await searchParams;

  if (!hotel) return <NoHotelState />;

  const today = getHotelToday(hotel.timezone);
  const daysInView = parseViewDays(params.view);
  const visibleStart = parseStartDate(params.start, today);
  const visibleEnd = addDays(visibleStart, daysInView);
  const dates = getDateRange(visibleStart, daysInView);
  const previousStart = addDays(visibleStart, -daysInView);
  const nextStart = addDays(visibleStart, daysInView);

  const supabase = await createClient();
  const [roomsResult, reservationsResult] = await Promise.all([
    supabase
      .from("rooms")
      .select("id, number, floor, housekeeping_status, category_id, room_categories(name, code)")
      .eq("hotel_id", hotel.id)
      .order("floor", { ascending: true, nullsFirst: false })
      .order("number", { ascending: true }),
    supabase
      .from("reservations")
      .select("id, room_id, primary_guest_id, status, check_in, check_out, adults, children, guests(first_name, last_name, email)")
      .eq("hotel_id", hotel.id)
      .lt("check_in", visibleEnd)
      .gt("check_out", visibleStart)
      .order("check_in", { ascending: true }),
  ]);

  if (roomsResult.error) throw new Error(`Could not load calendar rooms: ${roomsResult.error.message}`);
  if (reservationsResult.error) throw new Error(`Could not load calendar reservations: ${reservationsResult.error.message}`);

  const rooms = (roomsResult.data ?? []) as CalendarRoom[];
  const reservations = (reservationsResult.data ?? []) as CalendarReservation[];
  const reservationsByRoom = groupReservationsByRoom(reservations);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 xl:flex-row xl:items-end xl:justify-between">
        <div>
          <h1 className="text-3xl font-bold">Calendar</h1>
          <p className="text-muted-foreground">Room plan and reservations overview</p>
        </div>
        <div className="flex flex-col gap-3 sm:items-end">
          <p className="text-sm font-medium text-muted-foreground">
            {formatRangeDate(visibleStart)} – {formatRangeDate(addDays(visibleEnd, -1))}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="secondary"><Link href={`/calendar?start=${previousStart}&view=${daysInView}`}>Previous</Link></Button>
            <Button asChild variant="ghost"><Link href={`/calendar?start=${today}&view=${daysInView}`}>Today</Link></Button>
            <Button asChild variant="secondary"><Link href={`/calendar?start=${nextStart}&view=${daysInView}`}>Next</Link></Button>
          </div><div className="flex flex-wrap gap-2">{[7, 14, 30].map((view) => <Button key={view} asChild variant={view === daysInView ? "default" : "secondary"}><Link href={`/calendar?start=${visibleStart}&view=${view}`}>{view === 7 ? "Week" : `${view}-day`}</Link></Button>)}</div>
        </div>
      </div>

      {!rooms.length ? (
        <Card className="shadow-soft">
          <CardHeader>
            <CardTitle>No rooms yet</CardTitle>
            <CardDescription>No rooms yet. Create rooms first.</CardDescription>
          </CardHeader>
          <CardContent><Button asChild><Link href="/rooms">Create rooms first</Link></Button></CardContent>
        </Card>
      ) : (
        <Card className="overflow-hidden shadow-soft">
          <div className="overflow-x-auto">
            <div className="min-w-max" style={{ "--date-column-width": `${DATE_COLUMN_WIDTH_REM}rem` } as React.CSSProperties}>
              <div className="sticky top-0 z-20 grid border-b bg-card" style={{ gridTemplateColumns: `13rem repeat(${daysInView}, var(--date-column-width))` }}>
                <div className="sticky left-0 z-30 border-r bg-card p-4 text-xs font-semibold uppercase tracking-[0.18em] text-muted-foreground">Room</div>
                {dates.map((date) => {
                  const header = formatDateHeader(date);
                  const isToday = date === today;
                  return <div key={date} className={cn("border-r p-3 text-center text-sm", isToday && "bg-blue-50 text-blue-900")}><div className="font-semibold">{header.weekday}</div><div className="text-muted-foreground">{header.dayMonth}</div></div>;
                })}
              </div>
              {rooms.map((room) => {
                const roomReservations = reservationsByRoom.get(room.id) ?? [];
                const rowHeight = Math.max(6, 4.25 + roomReservations.length * 1.75);
                return (
                  <div key={room.id} className={cn("grid border-b last:border-b-0", room.housekeeping_status === "out_of_order" && "bg-red-50/60")} style={{ gridTemplateColumns: `13rem repeat(${daysInView}, var(--date-column-width))`, minHeight: `${rowHeight}rem` }}>
                    <RoomCell room={room} />
                    <div className="relative col-span-14 grid" style={{ gridTemplateColumns: `repeat(${daysInView}, var(--date-column-width))` }}>
                      {dates.map((date) => <Link key={`${room.id}-${date}`} href={`/reservations#new-reservation`} title={`Create reservation for room ${room.number} on ${date}`} className={cn("border-r bg-white/55 hover:bg-blue-50", date === today && "bg-blue-50/70")} />)}
                      <div className="pointer-events-none absolute inset-x-0 top-3 grid gap-y-2 px-1" style={{ gridTemplateColumns: `repeat(${daysInView}, var(--date-column-width))` }}>
                        {roomReservations.map((reservation, lane) => {
                          const range = clampReservationToRange(reservation, visibleStart, visibleEnd);
                          if (!range) return null;
                          return (
                            <Link key={reservation.id} href="/reservations" className={cn("pointer-events-auto relative mx-1 overflow-hidden rounded-xl border px-3 py-2 text-xs font-medium shadow-sm transition hover:shadow-md", statusClasses[reservation.status], range.continuesFromLeft && "rounded-l-sm before:absolute before:left-1 before:top-1/2 before:-translate-y-1/2 before:content-['‹']", range.continuesToRight && "rounded-r-sm after:absolute after:right-1 after:top-1/2 after:-translate-y-1/2 after:content-['›']")} style={{ gridColumn: `${range.startIndex + 1} / span ${range.span}`, gridRow: lane + 1 }} title={`${guestName(reservation.guests)} · Room ${room.number} · ${reservation.check_in} → ${reservation.check_out}`}>
                              <span className="block truncate">{guestName(reservation.guests)} · {reservation.adults}A{reservation.children ? ` ${reservation.children}C` : ""}</span>
                              <span className="block truncate text-[0.68rem] opacity-80">Room {room.number} · {label(reservation.status)}</span>
                            </Link>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </Card>
      )}
    </div>
  );
}

function RoomCell({ room }: { room: CalendarRoom }) {
  const category = room.room_categories?.code ?? room.room_categories?.name ?? "Room";
  return <div className="sticky left-0 z-10 border-r bg-card p-4"><div className="text-lg font-semibold">{room.number}</div><div className="mt-1 text-xs text-muted-foreground">{category}{room.floor ? ` · Floor ${room.floor}` : ""}</div><span className={cn("mt-3 inline-flex rounded-full px-2 py-1 text-xs font-medium", housekeepingClasses[room.housekeeping_status])}>{label(room.housekeeping_status)}</span></div>;
}

function groupReservationsByRoom(reservations: CalendarReservation[]) {
  const grouped = new Map<string, CalendarReservation[]>();
  for (const reservation of reservations) {
    const current = grouped.get(reservation.room_id) ?? [];
    current.push(reservation);
    grouped.set(reservation.room_id, current);
  }
  return grouped;
}

function parseViewDays(view: string | string[] | undefined) {
  const raw = Array.isArray(view) ? view[0] : view;
  const parsed = Number(raw ?? DEFAULT_DAYS_IN_VIEW);
  return [7, 14, 30].includes(parsed) ? parsed : DEFAULT_DAYS_IN_VIEW;
}

function getHotelToday(timezone: string) {
  try {
    return getTodayInTimeZone(timezone);
  } catch {
    return todayInServerTimezone();
  }
}

function guestName(guest: CalendarReservation["guests"]) {
  if (!guest) return "Unknown guest";
  return `${guest.first_name ? `${guest.first_name} ` : ""}${guest.last_name}`;
}

function label(value: string) { return value.replaceAll("_", " "); }

const statusClasses: Record<ReservationStatus, string> = {
  inquiry: "border-gray-300 bg-gray-100 text-gray-800",
  confirmed: "border-blue-300 bg-blue-100 text-blue-900",
  checked_in: "border-green-300 bg-green-100 text-green-900",
  checked_out: "border-slate-300 bg-slate-100 text-slate-700",
  cancelled: "border-red-200 bg-red-50 text-red-700 opacity-60 line-through",
  no_show: "border-orange-300 bg-orange-100 text-orange-900",
};

const housekeepingClasses: Record<HousekeepingStatus, string> = {
  clean: "bg-green-100 text-green-800",
  dirty: "bg-orange-100 text-orange-800",
  inspected: "bg-blue-100 text-blue-800",
  out_of_order: "bg-red-100 text-red-800",
};
