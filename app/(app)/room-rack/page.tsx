import Link from "next/link";
import { NoHotelState } from "@/components/no-hotel-state";
import { HousekeepingBadge, StatusBadge, formatGuestName } from "@/components/front-office-utils";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { getCurrentHotel, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import type { HousekeepingStatus, ReservationStatus } from "@/types/domain";

type Params = { floor?: string; category?: string; status?: string };
export default async function RoomRackPage({ searchParams }: { searchParams: Promise<Params> }) {
  const user = await requireUser();
  const hotel = await getCurrentHotel(user.id);
  const params = await searchParams;
  if (!hotel) return <NoHotelState />;
  const today = new Date().toISOString().slice(0, 10);
  const supabase = await createClient();
  const [roomsResult, reservationsResult] = await Promise.all([
    supabase.from("rooms").select("id, number, floor, housekeeping_status, room_categories(id, name, code)").eq("hotel_id", hotel.id).order("floor", { ascending: true, nullsFirst: false }).order("number"),
    supabase.from("reservations").select("id, room_id, status, check_in, check_out, adults, children, guests(first_name,last_name,email)").eq("hotel_id", hotel.id).lte("check_in", today).gte("check_out", today).in("status", ["confirmed", "checked_in"]),
  ]);
  const reservations = reservationsResult.data ?? [];
  const stayByRoom = new Map(reservations.map((reservation) => [reservation.room_id, reservation]));
  const sourceRooms = roomsResult.data ?? [];
  const rooms = sourceRooms.filter((room) => (!params.floor || room.floor === params.floor) && (!params.category || room.room_categories?.id === params.category) && (!params.status || room.housekeeping_status === params.status));
  const floors = Array.from(new Set(sourceRooms.map((room) => room.floor).filter(Boolean)));
  const categories = sourceRooms.reduce<{ id: string; name: string; code: string | null }[]>((items, room) => {
    const category = room.room_categories;
    if (category && !items.some((item) => item.id === category.id)) items.push(category);
    return items;
  }, []);
  return <div className="space-y-5"><header><p className="text-xs font-semibold uppercase tracking-[0.22em] text-blue-700">Front Office</p><h1 className="text-3xl font-bold">Room Rack</h1><p className="text-muted-foreground">Live operational room cards for housekeeping, occupancy, arrivals, and departures.</p></header><Card><CardContent className="pt-6"><form className="grid gap-3 md:grid-cols-4"><select name="floor" defaultValue={params.floor ?? ""} className="h-10 rounded-xl border bg-white px-3 text-sm"><option value="">All floors</option>{floors.map((floor) => <option key={floor ?? ""} value={floor ?? ""}>Floor {floor}</option>)}</select><select name="category" defaultValue={params.category ?? ""} className="h-10 rounded-xl border bg-white px-3 text-sm"><option value="">All categories</option>{categories.map((category) => <option key={category?.id} value={category?.id}>{category?.code ?? category?.name}</option>)}</select><select name="status" defaultValue={params.status ?? ""} className="h-10 rounded-xl border bg-white px-3 text-sm"><option value="">All statuses</option><option value="clean">Clean</option><option value="dirty">Dirty</option><option value="inspected">Inspected</option><option value="out_of_order">Out of order</option></select><Button type="submit">Apply filters</Button></form></CardContent></Card><div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{rooms.map((room) => { const stay = stayByRoom.get(room.id); const arrivalToday = stay?.check_in === today; const departureToday = stay?.check_out === today; return <Card key={room.id} className="overflow-hidden border-slate-200"><CardContent className="p-0"><div className="border-b bg-slate-50 p-4"><div className="flex items-start justify-between gap-3"><div><p className="text-xs uppercase tracking-wide text-muted-foreground">{room.room_categories?.code ?? room.room_categories?.name ?? "Room"}</p><h2 className="text-4xl font-bold text-slate-900">{room.number}</h2></div><HousekeepingBadge status={room.housekeeping_status as HousekeepingStatus}/></div><p className="mt-2 text-sm text-muted-foreground">Floor {room.floor ?? "—"}</p></div><div className="space-y-3 p-4"><div><p className="text-xs font-semibold uppercase text-muted-foreground">Current guest</p><p className="font-medium">{stay ? formatGuestName(stay.guests) : "Vacant"}</p><p className="text-xs text-muted-foreground">{stay ? `${stay.adults} adults · ${stay.children} children` : "No current occupancy"}</p></div><div className="flex flex-wrap gap-2">{stay ? <StatusBadge status={stay.status as ReservationStatus}/> : <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700">Available</span>}{arrivalToday ? <span className="rounded-full bg-blue-50 px-2.5 py-1 text-xs font-semibold text-blue-700">Arrival today</span> : null}{departureToday ? <span className="rounded-full bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-700">Departure today</span> : null}{room.housekeeping_status === "out_of_order" ? <span className="rounded-full bg-rose-50 px-2.5 py-1 text-xs font-semibold text-rose-700">Out Of Order</span> : null}</div><div className="flex flex-wrap gap-2 pt-2"><Button asChild size="sm" variant="secondary"><Link href="/reservations?filter=arrivals">Check In</Link></Button><Button asChild size="sm" variant="secondary"><Link href="/reservations?filter=departures">Check Out</Link></Button><Button asChild size="sm" variant="secondary"><Link href="/rooms">Change Status</Link></Button><Button asChild size="sm"><Link href="/reservations">Open Reservation</Link></Button></div></div></CardContent></Card>; })}</div></div>;
}
