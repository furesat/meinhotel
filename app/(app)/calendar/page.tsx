import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { CalendarWorkspace } from "@/components/front-office/calendar";
import { NoHotelState } from "@/components/no-hotel-state";
import { getCurrentHotel, requireUser } from "@/lib/auth";
import { addDays, getDateRange, parseStartDate } from "@/lib/calendar/date-range";
import { createClient } from "@/lib/supabase/server";
import { hotelToday, normalizeDateInput, type FrontOfficeGuest, type FrontOfficeReservation, type FrontOfficeRoom } from "@/lib/front-office/metrics";

const DEFAULT_DAYS_IN_VIEW = 14;
type CalendarPageParams = { start?: string | string[]; view?: string | string[]; reservationId?: string; createRoomId?: string; createDate?: string; createCheckOut?: string };

export default async function CalendarPage({ searchParams }: { searchParams: Promise<CalendarPageParams> }) {
  const user = await requireUser();
  const hotel = await getCurrentHotel(user.id);
  const params = await searchParams;
  if (!hotel) return <NoHotelState />;

  const today = hotelToday(hotel.timezone);
  const daysInView = parseViewDays(params.view);
  const visibleStart = parseStartDate(params.start, today);
  const visibleEnd = addDays(visibleStart, daysInView);
  const dates = getDateRange(visibleStart, daysInView);
  const supabase = await createClient();
  const [roomsResult, guestsResult, reservationsResult] = await Promise.all([
    supabase.from("rooms").select("id, number, floor, housekeeping_status, category_id, room_categories(id, name, code, max_occupancy)").eq("hotel_id", hotel.id).order("floor", { ascending: true, nullsFirst: false }).order("number", { ascending: true }),
    supabase.from("guests").select("id, first_name, last_name, email, phone").eq("hotel_id", hotel.id).order("last_name"),
    supabase.from("reservations").select("id, room_id, primary_guest_id, status, check_in, check_out, adults, children, notes, rooms(id, number, housekeeping_status, room_categories(code, name)), guests(id, first_name, last_name, email, phone), reservation_guests(guest_id, guests(id, first_name, last_name, email, phone))").eq("hotel_id", hotel.id).lt("check_in", visibleEnd).gt("check_out", visibleStart).order("check_in", { ascending: true }),
  ]);
  if (roomsResult.error) throw new Error(`Could not load calendar rooms: ${roomsResult.error.message}`);
  if (guestsResult.error) throw new Error(`Could not load calendar guests: ${guestsResult.error.message}`);
  if (reservationsResult.error) throw new Error(`Could not load calendar reservations: ${reservationsResult.error.message}`);

  const rooms = (roomsResult.data ?? []) as FrontOfficeRoom[];
  const guests = (guestsResult.data ?? []) as FrontOfficeGuest[];
  const reservations = (reservationsResult.data ?? []) as FrontOfficeReservation[];
  return <div className="space-y-6"><header><p className="text-xs font-semibold uppercase tracking-[0.22em] text-blue-700">Front Office</p><h1 className="text-3xl font-bold">Calendar</h1><p className="text-muted-foreground">Room plan with create-from-cell flow and reservation drawer.</p></header>{!rooms.length ? <Card className="shadow-soft"><CardHeader><CardTitle>No rooms yet</CardTitle><CardDescription>No rooms yet. Create rooms first.</CardDescription></CardHeader><CardContent><Button asChild><Link href="/rooms">Create rooms first</Link></Button></CardContent></Card> : <CalendarWorkspace rooms={rooms} guests={guests} reservations={reservations} dates={dates} today={today} visibleStart={visibleStart} visibleEnd={visibleEnd} daysInView={daysInView} selectedReservationId={params.reservationId} createRoomId={params.createRoomId} createDate={params.createDate ? normalizeDateInput(params.createDate, visibleStart) : undefined} createCheckOut={params.createCheckOut ? normalizeDateInput(params.createCheckOut, addDays(normalizeDateInput(params.createDate, visibleStart), 1)) : undefined} hotelId={hotel.id} />}</div>;
}

function parseViewDays(view: string | string[] | undefined) {
  const raw = Array.isArray(view) ? view[0] : view;
  const parsed = Number(raw ?? DEFAULT_DAYS_IN_VIEW);
  return [7, 14, 30].includes(parsed) ? parsed : DEFAULT_DAYS_IN_VIEW;
}
