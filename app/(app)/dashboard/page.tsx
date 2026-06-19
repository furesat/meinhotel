import Link from "next/link";
import { NoHotelState } from "@/components/no-hotel-state";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/front-office-utils";
import { getCurrentHotel } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import type { ReservationStatus } from "@/types/domain";

export default async function DashboardPage() {
  const hotel = await getCurrentHotel();
  if (!hotel) return <NoHotelState />;
  const today = new Date().toISOString().slice(0, 10);
  const supabase = await createClient();
  const [roomsResult, reservationsResult] = await Promise.all([
    supabase.from("rooms").select("id, housekeeping_status").eq("hotel_id", hotel.id),
    supabase.from("reservations").select("id, status, check_in, check_out, adults, children, rooms(number), guests(first_name,last_name)").eq("hotel_id", hotel.id).order("check_in").limit(100),
  ]);
  const rooms = roomsResult.data ?? [];
  const reservations = reservationsResult.data ?? [];
  const arrivals = reservations.filter((reservation) => reservation.check_in === today && ["confirmed", "inquiry"].includes(reservation.status));
  const departures = reservations.filter((reservation) => reservation.check_out === today && reservation.status === "checked_in");
  const inHouse = reservations.filter((reservation) => reservation.status === "checked_in");
  const availableRooms = Math.max(0, rooms.length - inHouse.length - rooms.filter((room) => room.housekeeping_status === "out_of_order").length);
  const dirtyRooms = rooms.filter((room) => room.housekeeping_status === "dirty").length;
  const outOfOrder = rooms.filter((room) => room.housekeeping_status === "out_of_order").length;
  const occupancy = rooms.length ? Math.round((inHouse.length / rooms.length) * 100) : 0;
  const breakdown = ["inquiry", "confirmed", "checked_in", "checked_out", "cancelled", "no_show"] as ReservationStatus[];
  return <div className="space-y-6"><header className="flex flex-col gap-3 xl:flex-row xl:items-end xl:justify-between"><div><p className="text-xs font-semibold uppercase tracking-[0.22em] text-blue-700">Front Office Command Center</p><h1 className="text-3xl font-bold">Dashboard</h1><p className="text-muted-foreground">Today&apos;s operational view for {hotel.name}.</p></div><Button asChild><Link href="/calendar">Open room plan</Link></Button></header><div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-6">{[{ label: "Arrivals Today", value: arrivals.length }, { label: "Departures Today", value: departures.length }, { label: "In House", value: inHouse.length }, { label: "Available Rooms", value: availableRooms }, { label: "Dirty Rooms", value: dirtyRooms }, { label: "Out Of Order", value: outOfOrder }].map((item) => <Card key={item.label}><CardContent className="pt-6"><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{item.label}</p><p className="mt-2 text-3xl font-bold">{item.value}</p></CardContent></Card>)}</div><div className="grid gap-4 xl:grid-cols-[1fr_1fr]"><Card><CardHeader><CardTitle>Reservation status breakdown</CardTitle></CardHeader><CardContent className="space-y-3">{breakdown.map((status) => { const count = reservations.filter((reservation) => reservation.status === status).length; return <div key={status} className="flex items-center justify-between border-b pb-2 last:border-b-0"><StatusBadge status={status}/><span className="font-semibold">{count}</span></div>; })}</CardContent></Card><Card><CardHeader><CardTitle>Occupancy</CardTitle></CardHeader><CardContent><div className="h-4 overflow-hidden rounded-full bg-slate-100"><div className="h-full bg-blue-600" style={{ width: `${occupancy}%` }}/></div><p className="mt-3 text-3xl font-bold">{occupancy}%</p><p className="text-sm text-muted-foreground">{inHouse.length} occupied of {rooms.length} rooms</p></CardContent></Card><Card><CardHeader><CardTitle>Upcoming arrivals</CardTitle></CardHeader><CardContent className="space-y-2">{reservations.filter((reservation) => reservation.check_in >= today && ["confirmed", "inquiry"].includes(reservation.status)).slice(0, 8).map((reservation) => <div key={reservation.id} className="flex items-center justify-between rounded-xl border p-3 text-sm"><span>{reservation.check_in} · Room {reservation.rooms?.number ?? "—"}</span><StatusBadge status={reservation.status as ReservationStatus}/></div>)}{!arrivals.length ? <p className="text-sm text-muted-foreground">No arrivals due today.</p> : null}</CardContent></Card><Card><CardHeader><CardTitle>Housekeeping summary</CardTitle></CardHeader><CardContent className="grid grid-cols-2 gap-3 text-sm">{["clean", "dirty", "inspected", "out_of_order"].map((status) => <div key={status} className="rounded-xl border p-3"><p className="capitalize text-muted-foreground">{status.replaceAll("_", " ")}</p><p className="text-2xl font-bold">{rooms.filter((room) => room.housekeeping_status === status).length}</p></div>)}</CardContent></Card></div></div>;
}
