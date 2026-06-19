import { getCurrentHotel, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { addReservationGuest, changeReservationStatus, createReservation, deleteReservation, removeReservationGuest, updateReservation } from "@/server/actions/reservations";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { reservationStatuses, type ReservationStatus } from "@/types/domain";
import type { Database } from "@/types/database";

type Room = Pick<Database["public"]["Tables"]["rooms"]["Row"], "id" | "number" | "housekeeping_status">;
type Guest = Pick<Database["public"]["Tables"]["guests"]["Row"], "id" | "first_name" | "last_name" | "email">;
type Reservation = Database["public"]["Tables"]["reservations"]["Row"] & { rooms: { number: string } | null; guests: Guest | null; reservation_guests: { guest_id: string; guests: Guest | null }[] };

const transitions: Record<ReservationStatus, ReservationStatus[]> = {
  inquiry: ["confirmed", "cancelled"],
  confirmed: ["checked_in", "cancelled", "no_show"],
  checked_in: ["checked_out"],
  checked_out: [],
  cancelled: [],
  no_show: [],
};

export default async function ReservationsPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const user = await requireUser();
  const hotel = await getCurrentHotel(user.id);
  const params = await searchParams;
  if (!hotel) return <Card><CardHeader><CardTitle>Create a hotel first</CardTitle><CardDescription>Reservations need an active hotel.</CardDescription></CardHeader></Card>;

  const supabase = await createClient();
  const [roomsResult, guestsResult, reservationsResult] = await Promise.all([
    supabase.from("rooms").select("id, number, housekeeping_status").eq("hotel_id", hotel.id).order("number"),
    supabase.from("guests").select("id, first_name, last_name, email").eq("hotel_id", hotel.id).order("last_name"),
    supabase.from("reservations").select("*, rooms(number), guests(id, first_name, last_name, email), reservation_guests(guest_id, guests(id, first_name, last_name, email))").eq("hotel_id", hotel.id).order("check_in", { ascending: true }),
  ]);
  const queryError = roomsResult.error ?? guestsResult.error ?? reservationsResult.error;
  const rooms = roomsResult.data ?? [];
  const guests = guestsResult.data ?? [];
  const reservations = (reservationsResult.data ?? []) as Reservation[];

  return <div className="space-y-6"><div><h1 className="text-3xl font-bold">Reservations</h1><p className="text-muted-foreground">Create and manage core room reservations without calendar logic.</p></div>{params.error ? <p className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{params.error}</p> : null}{queryError ? <p className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">Could not load reservations data: {queryError.message}</p> : null}
    <Card><CardHeader><CardTitle>New reservation</CardTitle>{!rooms.length || !guests.length ? <CardDescription>Create at least one room and one guest before adding reservations.</CardDescription> : null}</CardHeader><CardContent><ReservationForm action={createReservation} rooms={rooms} guests={guests} submit="Create reservation" disabled={!rooms.length || !guests.length || Boolean(queryError)}/></CardContent></Card>
    <div className="grid gap-4">{reservations.map((reservation) => <Card key={reservation.id}><CardHeader><CardTitle>{guestName(reservation.guests)} · Room {reservation.rooms?.number ?? "Unknown"}</CardTitle><CardDescription>{reservation.check_in} → {reservation.check_out} · {reservation.adults} adult(s), {reservation.children} child(ren) · {label(reservation.status)}</CardDescription></CardHeader><CardContent className="space-y-4"><ReservationForm id={`reservation-${reservation.id}`} action={updateReservation} rooms={rooms} guests={guests} reservation={reservation} submit="Save"/><div className="flex flex-wrap gap-2"><Button type="submit" form={`reservation-${reservation.id}`}>Save</Button><StatusForm reservation={reservation}/><form action={deleteReservation}><input type="hidden" name="id" value={reservation.id}/><Button type="submit" variant="secondary">Delete</Button></form></div><ReservationGuests reservation={reservation} guests={guests}/></CardContent></Card>)}{!reservations.length ? <p className="text-sm text-muted-foreground">No reservations yet.</p> : null}</div></div>;
}

function ReservationForm({ action, rooms, guests, reservation, id, submit, disabled }: { action: (formData: FormData) => Promise<void>; rooms: Room[]; guests: Guest[]; reservation?: Reservation; id?: string; submit: string; disabled?: boolean }) {
  return <form id={id} action={action} className="grid gap-4 md:grid-cols-4">{reservation?.id ? <input type="hidden" name="id" value={reservation.id}/> : null}<Select name="room_id" label="Room" defaultValue={reservation?.room_id} required><option value="">Select room</option>{rooms.map((room) => <option key={room.id} value={room.id}>{room.number}{room.housekeeping_status === "out_of_order" ? " (out of order)" : ""}</option>)}</Select><Select name="primary_guest_id" label="Primary guest" defaultValue={reservation?.primary_guest_id} required><option value="">Select guest</option>{guests.map((guest) => <option key={guest.id} value={guest.id}>{guestName(guest)}</option>)}</Select><Field name="check_in" label="Check-in" type="date" required defaultValue={reservation?.check_in}/><Field name="check_out" label="Check-out" type="date" required defaultValue={reservation?.check_out}/><Field name="adults" label="Adults" type="number" required defaultValue={reservation?.adults ?? 1}/><Field name="children" label="Children" type="number" required defaultValue={reservation?.children ?? 0}/><Select name="status" label="Status" defaultValue={reservation?.status ?? "confirmed"} disabled={Boolean(reservation)}>{reservationStatuses.map((status) => <option key={status} value={status}>{label(status)}</option>)}</Select><div><Label>Notes</Label><Input name="notes" defaultValue={reservation?.notes ?? ""}/></div>{!id ? <Button type="submit" className="md:w-fit" disabled={disabled}>{submit}</Button> : null}</form>;
}

function StatusForm({ reservation }: { reservation: Reservation }) {
  const allowed = transitions[reservation.status as ReservationStatus];
  if (!allowed.length) return <span className="rounded-xl bg-muted px-3 py-2 text-sm text-muted-foreground">Final status</span>;
  return <form action={changeReservationStatus} className="flex gap-2"><input type="hidden" name="id" value={reservation.id}/><select name="status" className="flex h-10 rounded-xl border bg-white px-3 py-2 text-sm">{allowed.map((status) => <option key={status} value={status}>{label(status)}</option>)}</select><Button type="submit" variant="secondary">Change status</Button></form>;
}

function ReservationGuests({ reservation, guests }: { reservation: Reservation; guests: Guest[] }) {
  const assigned = new Set([reservation.primary_guest_id, ...reservation.reservation_guests.map((guest) => guest.guest_id)]);
  return <div className="rounded-xl border p-4"><h3 className="font-semibold">Additional guests</h3><div className="mt-2 flex flex-wrap gap-2">{reservation.reservation_guests.length ? reservation.reservation_guests.map((entry) => <form key={entry.guest_id} action={removeReservationGuest} className="flex items-center gap-2 rounded-full bg-muted px-3 py-1 text-sm"><input type="hidden" name="reservation_id" value={reservation.id}/><input type="hidden" name="guest_id" value={entry.guest_id}/><span>{guestName(entry.guests)}</span><button className="font-semibold" type="submit">×</button></form>) : <p className="text-sm text-muted-foreground">No additional guests assigned.</p>}</div><form action={addReservationGuest} className="mt-3 flex flex-col gap-2 sm:flex-row"><input type="hidden" name="reservation_id" value={reservation.id}/><select name="guest_id" required className="flex h-10 rounded-xl border bg-white px-3 py-2 text-sm"><option value="">Add guest</option>{guests.filter((guest) => !assigned.has(guest.id)).map((guest) => <option key={guest.id} value={guest.id}>{guestName(guest)}</option>)}</select><Button type="submit" variant="secondary">Add guest</Button></form></div>;
}

function Field(props: { name: string; label: string; type?: string; required?: boolean; defaultValue?: string | number }) { return <div><Label htmlFor={props.name}>{props.label}</Label><Input id={props.name} {...props}/></div>; }
function Select(props: { name: string; label: string; required?: boolean; defaultValue?: string; disabled?: boolean; children: React.ReactNode }) { return <div><Label>{props.label}</Label><select name={props.name} defaultValue={props.defaultValue} required={props.required} disabled={props.disabled} className="flex h-10 w-full rounded-xl border bg-white px-3 py-2 text-sm disabled:cursor-not-allowed disabled:bg-muted disabled:text-muted-foreground">{props.children}</select></div>; }
function guestName(guest: Guest | null) { return guest ? `${guest.first_name ? `${guest.first_name} ` : ""}${guest.last_name}${guest.email ? ` (${guest.email})` : ""}` : "Unknown guest"; }
function label(value: string) { return value.replaceAll("_", " "); }
