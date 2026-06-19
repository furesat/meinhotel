import Link from "next/link";
import { NoHotelState } from "@/components/no-hotel-state";
import { HousekeepingBadge, StatusBadge, formatGuestName, nights } from "@/components/front-office-utils";
import { Button } from "@/components/ui/button";
import { RoomRackCardMenu } from "@/components/front-office/calendar-interactions";
import { Card, CardContent } from "@/components/ui/card";
import { getCurrentHotel, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { hotelToday, isArrivalToday, isDepartureToday, isOccupiedOn, type FrontOfficeReservation, type FrontOfficeRoom } from "@/lib/front-office/metrics";
import { changeReservationStatus } from "@/server/actions/reservations";
import { updateRoomHousekeepingStatusAction } from "@/server/actions/rooms";
import type { HousekeepingStatus, ReservationStatus } from "@/types/domain";

type Params = { floor?: string; category?: string; status?: string; occupancy?: string };
export default async function RoomRackPage({ searchParams }: { searchParams: Promise<Params> }) {
  const user = await requireUser();
  const hotel = await getCurrentHotel(user.id);
  const params = await searchParams;
  if (!hotel) return <NoHotelState />;
  const today = hotelToday(hotel.timezone);
  const supabase = await createClient();
  const [roomsResult, reservationsResult] = await Promise.all([
    supabase.from("rooms").select("id, number, floor, housekeeping_status, room_categories(id, name, code, max_occupancy)").eq("hotel_id", hotel.id).order("floor", { ascending: true, nullsFirst: false }).order("number"),
    supabase.from("reservations").select("id, room_id, primary_guest_id, status, check_in, check_out, adults, children, notes, rooms(id, number, housekeeping_status), guests(id, first_name, last_name, email, phone)").eq("hotel_id", hotel.id).lte("check_in", today).gte("check_out", today).in("status", ["confirmed", "checked_in"]),
  ]);
  const queryError = roomsResult.error ?? reservationsResult.error;
  const reservations = (reservationsResult.data ?? []) as FrontOfficeReservation[];
  const sourceRooms = (roomsResult.data ?? []) as FrontOfficeRoom[];
  const stayByRoom = new Map(sourceRooms.map((room) => [room.id, pickRackReservation(room.id, reservations, today)]).filter((entry): entry is [string, FrontOfficeReservation] => Boolean(entry[1])));
  const rooms = sourceRooms.filter((room) => (!params.floor || room.floor === params.floor) && (!params.category || room.room_categories?.id === params.category) && (!params.status || room.housekeeping_status === params.status) && (!params.occupancy || (params.occupancy === "occupied" ? Boolean(stayByRoom.get(room.id)) : !stayByRoom.get(room.id))));
  const floors = Array.from(new Set(sourceRooms.map((room) => room.floor).filter(Boolean)));
  const categories = sourceRooms.reduce<{ id: string; name: string; code: string | null }[]>((items, room) => { const category = room.room_categories; if (category?.id && !items.some((item) => item.id === category.id)) items.push({ id: category.id, name: category.name, code: category.code }); return items; }, []);
  return <div className="space-y-5"><header><p className="text-xs font-semibold uppercase tracking-[0.22em] text-blue-700">Front Office</p><h1 className="text-3xl font-bold">Room Rack</h1><p className="text-muted-foreground">Live operational room cards with current stay, housekeeping, and arrival/departure state.</p></header>{queryError ? <p className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">Could not load room rack data: {queryError.message}</p> : null}<Card><CardContent className="pt-6"><form className="grid gap-3 md:grid-cols-5"><select name="floor" defaultValue={params.floor ?? ""} className="h-10 rounded-xl border bg-white px-3 text-sm"><option value="">All floors</option>{floors.map((floor) => <option key={floor ?? ""} value={floor ?? ""}>Floor {floor}</option>)}</select><select name="category" defaultValue={params.category ?? ""} className="h-10 rounded-xl border bg-white px-3 text-sm"><option value="">All categories</option>{categories.map((category) => <option key={category.id} value={category.id}>{category.code ?? category.name}</option>)}</select><select name="status" defaultValue={params.status ?? ""} className="h-10 rounded-xl border bg-white px-3 text-sm"><option value="">All statuses</option><option value="clean">Clean</option><option value="dirty">Dirty</option><option value="inspected">Inspected</option><option value="out_of_order">Out of order</option></select><select name="occupancy" defaultValue={params.occupancy ?? ""} className="h-10 rounded-xl border bg-white px-3 text-sm"><option value="">Any occupancy</option><option value="occupied">Occupied</option><option value="vacant">Vacant</option></select><Button type="submit">Apply filters</Button></form></CardContent></Card><div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">{rooms.map((room) => <RoomRackCard key={room.id} room={room} stay={stayByRoom.get(room.id)} today={today} hotelId={hotel.id} />)}</div>{!rooms.length ? <p className="rounded-xl border bg-white p-6 text-sm text-muted-foreground">No rooms match the current rack filters.</p> : null}</div>;
}

function RoomRackCard({ room, stay, today, hotelId }: { room: FrontOfficeRoom; stay?: FrontOfficeReservation; today: string; hotelId: string }) {
  const arrivalToday = stay ? isArrivalToday(stay, today) : false;
  const departureToday = stay ? isDepartureToday(stay, today) : false;
  const occupied = stay ? isOccupiedOn(stay, today) : false;
  return <RoomRackCardMenu roomId={room.id} hotelId={hotelId} createDate={today}><Card className="overflow-hidden border-slate-200"><CardContent className="p-0"><div className="border-b bg-slate-50 p-4"><div className="flex items-start justify-between gap-3"><div><p className="text-xs uppercase tracking-wide text-muted-foreground">{room.room_categories?.code ?? room.room_categories?.name ?? "Room"}</p><h2 className="text-4xl font-bold text-slate-900">{room.number}</h2><p className="text-sm text-muted-foreground">Floor {room.floor ?? "—"} · Capacity {room.room_categories?.max_occupancy ?? "—"}</p></div><HousekeepingBadge status={room.housekeeping_status} /></div></div><div className="space-y-4 p-4"><div className="grid grid-cols-2 gap-2 text-sm"><Metric label="Occupancy" value={occupied ? "Occupied" : "Vacant"} /><Metric label="Stay" value={stay ? `${nights(stay.check_in, stay.check_out)} nights` : "—"} /><Metric label="Arrival" value={arrivalToday ? "Today" : stay?.check_in ?? "—"} /><Metric label="Departure" value={departureToday ? "Today" : stay?.check_out ?? "—"} /></div><div className="rounded-xl border bg-white p-3"><p className="text-xs font-semibold uppercase text-muted-foreground">Current guest</p><p className="font-medium">{stay ? formatGuestName(stay.guests) : "No in-house guest"}</p><p className="text-xs text-muted-foreground">{stay ? `${stay.adults} adults · ${stay.children} children` : "Room is not occupied in the current hotel day"}</p></div><div className="flex flex-wrap gap-2">{stay ? <StatusBadge status={stay.status as ReservationStatus} /> : <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700">Available</span>}{arrivalToday ? <span className="rounded-full bg-blue-50 px-2.5 py-1 text-xs font-semibold text-blue-700">Arrival today</span> : null}{departureToday ? <span className="rounded-full bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-700">Departure today</span> : null}{room.housekeeping_status === "out_of_order" ? <span className="rounded-full bg-rose-50 px-2.5 py-1 text-xs font-semibold text-rose-700">Out Of Order</span> : null}</div><form action={updateRoomHousekeepingStatusAction} className="grid grid-cols-[1fr_auto] gap-2"><input type="hidden" name="id" value={room.id} /><input type="hidden" name="hotel_id" value={hotelId} /><select name="housekeeping_status" defaultValue={room.housekeeping_status} className="h-10 rounded-xl border bg-white px-3 text-sm">{(["clean", "dirty", "inspected", "out_of_order"] as HousekeepingStatus[]).map((status) => <option key={status} value={status}>{status.replaceAll("_", " ")}</option>)}</select><Button type="submit" variant="secondary">Set</Button></form><RoomRackActions roomId={room.id} stay={stay} today={today} /></div></CardContent></Card></RoomRackCardMenu>;
}

function RoomRackActions({ roomId, stay, today }: { roomId: string; stay?: FrontOfficeReservation; today: string }) {
  if (!stay) return <div className="flex flex-wrap gap-2"><Button asChild size="sm" variant="secondary"><Link href={`/calendar?createRoomId=${roomId}&createDate=${today}`}>Create Stay</Link></Button><Button type="button" size="sm" variant="secondary" disabled>No reservation</Button><Button type="button" size="sm" disabled>Check In</Button><Button type="button" size="sm" disabled>Check Out</Button></div>;
  return <div className="flex flex-wrap gap-2"><Button asChild size="sm" variant="secondary"><Link href={`/reservations?selected=${stay.id}`}>Open Reservation</Link></Button>{stay.status === "confirmed" ? <form action={changeReservationStatus}><input type="hidden" name="id" value={stay.id} /><input type="hidden" name="status" value="checked_in" /><Button type="submit" size="sm">Check In</Button></form> : <Button type="button" size="sm" disabled>Check In</Button>}{stay.status === "checked_in" ? <form action={changeReservationStatus}><input type="hidden" name="id" value={stay.id} /><input type="hidden" name="status" value="checked_out" /><Button type="submit" size="sm">Check Out</Button></form> : <Button type="button" size="sm" disabled>Check Out</Button>}</div>;
}

function pickRackReservation(roomId: string, reservations: FrontOfficeReservation[], today: string) {
  const roomReservations = reservations.filter((reservation) => reservation.room_id === roomId);
  return roomReservations.find((reservation) => isOccupiedOn(reservation, today))
    ?? roomReservations.find((reservation) => isArrivalToday(reservation, today))
    ?? roomReservations.find((reservation) => isDepartureToday(reservation, today));
}

function Metric({ label, value }: { label: string; value: string }) {
  return <div className="rounded-xl border bg-slate-50 p-2"><p className="text-[0.65rem] font-semibold uppercase tracking-wide text-muted-foreground">{label}</p><p className="font-semibold">{value}</p></div>;
}
