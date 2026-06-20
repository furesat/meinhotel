/* eslint-disable @typescript-eslint/no-explicit-any */
import Link from "next/link";
import { notFound } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { HousekeepingBadge, StatusBadge, formatGuestName } from "@/components/front-office-utils";
import { getCurrentHotel, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { hotelToday } from "@/lib/front-office/metrics";
import { activeOccupants, guestCardFor, guestCardSummary, type CurrentRoomStay, type RoomOccupant } from "@/lib/room-occupants/current-occupants";
import { addExistingGuestToRoomStay, assignStayGuestFolioWindow, createGuestAndAddToRoomStay, markStayGuestArrived, markStayGuestDeparted, removeStayGuest, setStayGuestPrimary } from "@/server/actions/room-occupants";
import { completeGuestCard, createGuestCardForStayGuestAction, verifyGuestCard } from "@/server/actions/guest-cards";

type PageProps = { params: Promise<{ id: string }> };

export default async function RoomDetailPage({ params }: PageProps) {
  const { id } = await params;
  const user = await requireUser();
  const hotel = await getCurrentHotel(user.id);
  if (!hotel) return null;
  const supabase: any = await createClient();
  const today = hotelToday(hotel.timezone);
  const roomResult = await supabase.from("rooms").select("id, number, floor, housekeeping_status, notes, room_categories(id, name, code, max_occupancy)").eq("hotel_id", hotel.id).eq("id", id).maybeSingle();
  if (!roomResult.data) notFound();
  const room = roomResult.data;
  const staysResult = await supabase.from("room_stays").select("id, reservation_id, room_id, check_in, check_out, status, reservations(id, status, primary_guest_id), stay_guests(id, guest_id, role, occupant_status, age_at_checkin, arrival_date, departure_date, folio_window, is_payer, guests(id, first_name, last_name, email, phone, date_of_birth, nationality, document_type, document_number, address_line, city, zip, country), guest_cards(id, completion_status, police_status, missing_required_fields))").eq("hotel_id", hotel.id).eq("room_id", id).lte("check_in", today).gt("check_out", today).in("status", ["reserved", "in_house"]).order("check_in");
  const currentStay = (staysResult.data?.[0] ?? null) as CurrentRoomStay | null;
  const guestsResult = await supabase.from("guests").select("id, first_name, last_name, email, phone").eq("hotel_id", hotel.id).order("last_name").limit(500);
  const guests = guestsResult.data ?? [];
  const occupants = activeOccupants(currentStay?.stay_guests ?? []);
  const summary = guestCardSummary(occupants);
  const returnTo = `/rooms/${room.id}`;

  return <div className="space-y-5">
    <header className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.22em] text-blue-700">Room detail</p>
        <h1 className="text-3xl font-bold">Room {room.number}</h1>
        <p className="text-muted-foreground">{room.room_categories?.code ?? room.room_categories?.name ?? "Room"}{room.floor ? ` · Floor ${room.floor}` : ""}</p>
      </div>
      <div className="flex flex-wrap gap-2"><HousekeepingBadge status={room.housekeeping_status} />{currentStay?.reservations ? <StatusBadge status={currentStay.reservations.status as any} /> : <span className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700">Vacant</span>}<Button asChild variant="secondary"><Link href="/room-rack">Back to rack</Link></Button></div>
    </header>

    <Card><CardHeader><CardTitle>Current room stay</CardTitle></CardHeader><CardContent className="grid gap-3 md:grid-cols-4"><Info label="Status" value={currentStay ? "Occupied" : "Vacant"} /><Info label="Reservation" value={currentStay ? currentStay.reservation_id.slice(0, 8) : "—"} href={currentStay ? `/reservations?selected=${currentStay.reservation_id}` : undefined} /><Info label="Stay dates" value={currentStay ? `${currentStay.check_in} to ${currentStay.check_out}` : "—"} /><Info label="Guest cards" value={currentStay ? `${summary.completed}/${summary.total} completed${summary.primaryCompleted ? " · primary OK" : ""}` : "—"} /></CardContent></Card>

    {currentStay ? <Card><CardHeader><CardTitle>Occupants</CardTitle></CardHeader><CardContent className="space-y-3">{occupants.map((occupant, index) => <OccupantCard key={occupant.id} index={index + 1} occupant={occupant} reservationId={currentStay.reservation_id} returnTo={returnTo} />)}{!occupants.length ? <p className="text-sm text-muted-foreground">No occupants assigned to this room stay.</p> : null}<AddGuestPanel roomStay={currentStay} guests={guests} returnTo={returnTo} /></CardContent></Card> : <Card><CardContent className="p-6 text-sm text-muted-foreground">No active room stay for today. Create or assign a reservation first.</CardContent></Card>}
  </div>;
}

function OccupantCard({ index, occupant, reservationId, returnTo }: { index: number; occupant: RoomOccupant; reservationId: string; returnTo: string }) {
  const card = guestCardFor(occupant);
  const missing = Array.isArray(card?.missing_required_fields) ? card?.missing_required_fields as string[] : [];
  return <div className="rounded-2xl border bg-white p-4 shadow-sm"><div className="flex flex-col gap-3 xl:flex-row xl:items-start xl:justify-between"><div><p className="text-xs font-semibold uppercase text-muted-foreground">Occupant {index}</p><h2 className="text-lg font-semibold">{formatGuestName(occupant.guests)}</h2><div className="mt-2 grid gap-1 text-sm text-muted-foreground sm:grid-cols-2 lg:grid-cols-3"><span>Role: <b className="text-foreground">{labelRole(occupant.role)}</b></span><span>Status: <b className="text-foreground">{labelStatus(occupant.occupant_status)}</b></span>{occupant.age_at_checkin != null ? <span>Age: <b className="text-foreground">{occupant.age_at_checkin}</b></span> : null}<span>Guest Card: <b className="text-foreground">{card?.completion_status ?? "DRAFT"}</b></span><span>Police: <b className="text-foreground">{card?.police_status ?? "NOT_READY"}</b></span><span>Folio: <b className="text-foreground">{occupant.folio_window === "main" ? "Main Folio" : `Window ${occupant.folio_window}`}</b></span></div>{missing.length ? <p className="mt-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">Missing: {missing.join(", ")}</p> : null}</div><div className="flex flex-wrap gap-2"><Button asChild size="sm" variant="secondary"><Link href={`/guests?selected=${occupant.guest_id}`}>Open Profile</Link></Button>{card ? <Button asChild size="sm" variant="secondary"><Link href={`/reservations/${reservationId}/registration?card=${card.id}`}>Open Guest Card</Link></Button> : <form action={createGuestCardForStayGuestAction}><input type="hidden" name="stay_guest_id" value={occupant.id} /><input type="hidden" name="return_to" value={returnTo} /><Button type="submit" size="sm" variant="secondary">Create Guest Card</Button></form>}</div></div><div className="mt-3 flex flex-wrap gap-2"><ActionForm action={setStayGuestPrimary} id={occupant.id} returnTo={returnTo} label="Set Primary" disabled={occupant.role === "PRIMARY"} /><ActionForm action={markStayGuestArrived} id={occupant.id} returnTo={returnTo} label="Mark Arrived" disabled={occupant.occupant_status === "IN_HOUSE"} /><ActionForm action={markStayGuestDeparted} id={occupant.id} returnTo={returnTo} label="Mark Departed" disabled={occupant.occupant_status === "DEPARTED"} />{card ? <ActionForm action={completeGuestCard} id={card.id} returnTo={returnTo} label="Complete Card" disabled={card.completion_status !== "DRAFT" || missing.length > 0} /> : null}{card ? <ActionForm action={verifyGuestCard} id={card.id} returnTo={returnTo} label="Verify Card" disabled={card.completion_status === "VERIFIED"} /> : null}<form action={assignStayGuestFolioWindow} className="flex gap-1"><input type="hidden" name="id" value={occupant.id} /><input type="hidden" name="return_to" value={returnTo} /><select name="folio_window" defaultValue={occupant.folio_window} className="h-9 rounded-lg border bg-white px-2 text-xs"><option value="main">Main Folio</option><option value="A">Window A</option><option value="B">Window B</option><option value="C">Window C</option></select><Button type="submit" size="sm" variant="ghost">Assign Folio</Button></form><ActionForm action={removeStayGuest} id={occupant.id} returnTo={returnTo} label="Remove" danger /></div></div>;
}

function AddGuestPanel({ roomStay, guests, returnTo }: { roomStay: CurrentRoomStay; guests: any[]; returnTo: string }) {
  return <details className="rounded-2xl border border-dashed p-4"><summary className="cursor-pointer font-semibold">Add guest to room</summary><div className="mt-4 grid gap-4 lg:grid-cols-2"><form action={addExistingGuestToRoomStay} className="space-y-3 rounded-xl border p-3"><h3 className="font-medium">Search existing guest</h3><input type="hidden" name="room_stay_id" value={roomStay.id} /><input type="hidden" name="return_to" value={returnTo} /><select name="guest_id" required className="h-10 w-full rounded-xl border bg-white px-3 text-sm"><option value="">Select guest</option>{guests.map((guest) => <option key={guest.id} value={guest.id}>{formatGuestName(guest)} {guest.email ? `· ${guest.email}` : ""}</option>)}</select><OccupantFields roomStay={roomStay} /><Button type="submit">Add existing guest</Button></form><form action={createGuestAndAddToRoomStay} className="space-y-3 rounded-xl border p-3"><h3 className="font-medium">Create new guest</h3><input type="hidden" name="room_stay_id" value={roomStay.id} /><input type="hidden" name="return_to" value={returnTo} /><div className="grid gap-2 sm:grid-cols-2"><input name="first_name" placeholder="First name" className="h-10 rounded-xl border px-3 text-sm" /><input name="last_name" placeholder="Last name" required className="h-10 rounded-xl border px-3 text-sm" /><input name="phone" placeholder="Phone" className="h-10 rounded-xl border px-3 text-sm" /><input name="email" type="email" placeholder="Email" className="h-10 rounded-xl border px-3 text-sm" /><input name="date_of_birth" type="date" className="h-10 rounded-xl border px-3 text-sm" /><input name="nationality" placeholder="Nationality" className="h-10 rounded-xl border px-3 text-sm" /></div><OccupantFields roomStay={roomStay} /><Button type="submit">Create and add</Button></form></div></details>;
}

function OccupantFields({ roomStay }: { roomStay: CurrentRoomStay }) {
  return <div className="grid gap-2 sm:grid-cols-2"><select name="role" defaultValue="ACCOMPANYING" className="h-10 rounded-xl border bg-white px-3 text-sm"><option value="PRIMARY">Primary</option><option value="ACCOMPANYING">Accompanying</option><option value="CHILD">Child</option><option value="INFANT">Infant</option><option value="TEEN">Teen</option><option value="SHARER">Sharer</option><option value="PAYER">Payer</option></select><input name="age_at_checkin" type="number" min="0" placeholder="Age at check-in" className="h-10 rounded-xl border px-3 text-sm" /><input name="arrival_date" type="date" defaultValue={roomStay.check_in} min={roomStay.check_in} max={roomStay.check_out} className="h-10 rounded-xl border px-3 text-sm" /><input name="departure_date" type="date" defaultValue={roomStay.check_out} min={roomStay.check_in} max={roomStay.check_out} className="h-10 rounded-xl border px-3 text-sm" /><select name="folio_window" defaultValue="main" className="h-10 rounded-xl border bg-white px-3 text-sm"><option value="main">Main Folio</option><option value="A">Window A</option><option value="B">Window B</option><option value="C">Window C</option></select><label className="flex items-center gap-2 text-sm"><input type="checkbox" name="create_guest_card" value="true" defaultChecked /> Create guest card</label></div>;
}

function ActionForm({ action, id, returnTo, label, disabled, danger }: { action: (formData: FormData) => void | Promise<void>; id: string; returnTo: string; label: string; disabled?: boolean; danger?: boolean }) {
  return <form action={action}><input type="hidden" name="id" value={id} /><input type="hidden" name="return_to" value={returnTo} /><Button type="submit" size="sm" variant="ghost" className={danger ? "text-rose-700 hover:text-rose-800" : undefined} disabled={disabled}>{label}</Button></form>;
}

function Info({ label, value, href }: { label: string; value: string; href?: string }) {
  const content = href ? <Link href={href} className="font-semibold text-blue-700 hover:underline">{value}</Link> : <span className="font-semibold">{value}</span>;
  return <div className="rounded-xl border bg-slate-50 p-3"><p className="text-xs font-semibold uppercase text-muted-foreground">{label}</p><p>{content}</p></div>;
}
function labelRole(role: string) { return role.charAt(0) + role.slice(1).toLowerCase(); }
function labelStatus(status: string) { return status.split("_").map(labelRole).join(" "); }
