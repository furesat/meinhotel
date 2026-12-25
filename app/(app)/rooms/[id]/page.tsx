/* eslint-disable @typescript-eslint/no-explicit-any */
import { ActionFeedback, type FeedbackParams } from "@/components/system/action-feedback";
import { CountrySelect } from "@/components/geo/country-select";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { HousekeepingBadge, StatusBadge, formatGuestName } from "@/components/front-office-utils";
import { getCurrentHotel, requireUser } from "@/lib/auth";
import { getAppLanguage } from "@/lib/i18n";
import { roomDetailStrings, type RoomDetailStrings } from "@/lib/front-office/room-detail-i18n";
import { createClient } from "@/lib/supabase/server";
import { hotelToday } from "@/lib/front-office/metrics";
import { activeOccupants, guestCardFor, guestCardSummary, type CurrentRoomStay, type RoomOccupant } from "@/lib/room-occupants/current-occupants";
import {
  addExistingGuestToRoomStay, assignStayGuestFolioWindow, createGuestAndAddToRoomStay,
  markStayGuestArrived, markStayGuestDeparted, removeStayGuest, setStayGuestPrimary,
} from "@/server/actions/room-occupants";
import { completeGuestCard, createGuestCardForStayGuestAction, verifyGuestCard } from "@/server/actions/guest-cards";

type PageProps = { params: Promise<{ id: string }> };

export default async function RoomDetailPage({ params, searchParams }: PageProps & { searchParams: Promise<FeedbackParams> }) {
  const { id } = await params;
  const language = await getAppLanguage();
  const ui = roomDetailStrings[language];
  const user = await requireUser();
  const hotel = await getCurrentHotel(user.id);
  if (!hotel) return null;

  const supabase: any = await createClient();
  const today = hotelToday(hotel.timezone);
  const roomResult = await supabase.from("rooms")
    .select("id, number, floor, housekeeping_status, notes, room_categories(id, name, code, max_occupancy)")
    .eq("hotel_id", hotel.id).eq("id", id).maybeSingle();
  if (!roomResult.data) notFound();
  const room = roomResult.data;
  const staysResult = await supabase.from("room_stays")
    .select("id, reservation_id, room_id, check_in, check_out, status, reservations(id, status, primary_guest_id), stay_guests(id, guest_id, role, occupant_status, age_at_checkin, arrival_date, departure_date, folio_window, is_payer, guests(id, first_name, last_name, email, phone, date_of_birth, nationality, document_type, document_number, address_line, city, zip, country), guest_cards(id, completion_status, police_status, missing_required_fields))")
    .eq("hotel_id", hotel.id).eq("room_id", id).lte("check_in", today).gt("check_out", today)
    .in("status", ["reserved", "in_house"]).order("check_in");
  const currentStay = (staysResult.data?.[0] ?? null) as CurrentRoomStay | null;
  const guestsResult = await supabase.from("guests")
    .select("id, first_name, last_name, email, phone")
    .eq("hotel_id", hotel.id).order("last_name").limit(500);
  const guests = guestsResult.data ?? [];
  const occupants = activeOccupants(currentStay?.stay_guests ?? []);
  const summary = guestCardSummary(occupants);
  const returnTo = `/rooms/${room.id}`;

  return (
    <div className="space-y-5">
      <ActionFeedback params={await searchParams} />
      <header className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.22em] text-blue-700">{ui.eyebrow}</p>
          <h1 className="text-3xl font-bold">{ui.room} {room.number}</h1>
          <p className="text-muted-foreground">
            {room.room_categories?.code ?? room.room_categories?.name ?? ui.room}
            {room.floor ? ` · ${ui.floor} ${room.floor}` : ""}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <HousekeepingBadge status={room.housekeeping_status} />
          {currentStay?.reservations
            ? <StatusBadge status={currentStay.reservations.status as any} />
            : <span className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700">{ui.vacant}</span>}
          <Button asChild variant="secondary"><Link href="/room-rack">{ui.back}</Link></Button>
        </div>
      </header>

      <Card>
        <CardHeader><CardTitle>{ui.currentStay}</CardTitle></CardHeader>
        <CardContent className="grid gap-3 md:grid-cols-4">
          <Info label={ui.status} value={currentStay ? ui.occupied : ui.vacant} />
          <Info label={ui.reservation} value={currentStay ? currentStay.reservation_id.slice(0, 8) : "—"} href={currentStay ? `/reservations?selected=${currentStay.reservation_id}` : undefined} />
          <Info label={ui.stayDates} value={currentStay ? `${currentStay.check_in} ${ui.to} ${currentStay.check_out}` : "—"} />
          <Info label={ui.guestCards} value={currentStay ? `${summary.completed}/${summary.total} ${ui.completed}${summary.primaryCompleted ? ` · ${ui.primaryOk}` : ""}` : "—"} />
        </CardContent>
      </Card>

      {currentStay ? (
        <Card>
          <CardHeader><CardTitle>{ui.occupants}</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            {occupants.map((occupant, index) => (
              <OccupantCard key={occupant.id} index={index + 1} occupant={occupant}
                reservationId={currentStay.reservation_id} returnTo={returnTo} ui={ui} />
            ))}
            {!occupants.length ? <p className="text-sm text-muted-foreground">{ui.noOccupants}</p> : null}
            <AddGuestPanel roomStay={currentStay} guests={guests} returnTo={returnTo} ui={ui} />
          </CardContent>
        </Card>
      ) : (
        <Card><CardContent className="p-6 text-sm text-muted-foreground">{ui.noStay}</CardContent></Card>
      )}
    </div>
  );
}

function OccupantCard({
  index, occupant, reservationId, returnTo, ui,
}: {
  index: number; occupant: RoomOccupant; reservationId: string; returnTo: string; ui: RoomDetailStrings;
}) {
  const card = guestCardFor(occupant);
  const missing = Array.isArray(card?.missing_required_fields) ? card.missing_required_fields as string[] : [];
  const labelOf = (labels: Record<string, string>, value: string) =>
    labels[value] ?? value.replaceAll("_", " ").toLocaleLowerCase();

  return (
    <div className="rounded-2xl border bg-white p-4 shadow-sm">
      <div className="flex flex-col gap-3 xl:flex-row xl:items-start xl:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase text-muted-foreground">{ui.occupant} {index}</p>
          <h2 className="text-lg font-semibold">{formatGuestName(occupant.guests)}</h2>
          <div className="mt-2 grid gap-1 text-sm text-muted-foreground sm:grid-cols-2 lg:grid-cols-3">
            <span>{ui.role}: <b className="text-foreground">{labelOf(ui.roles, occupant.role)}</b></span>
            <span>{ui.status}: <b className="text-foreground">{labelOf(ui.occupantStatuses, occupant.occupant_status)}</b></span>
            {occupant.age_at_checkin != null ? <span>{ui.age}: <b className="text-foreground">{occupant.age_at_checkin}</b></span> : null}
            <span>{ui.guestCard}: <b className="text-foreground">{labelOf(ui.cardStatuses, card?.completion_status ?? "DRAFT")}</b></span>
            <span>{ui.police}: <b className="text-foreground">{labelOf(ui.cardStatuses, card?.police_status ?? "NOT_READY")}</b></span>
            <span>{ui.folio}: <b className="text-foreground">
              {occupant.folio_window === "main" ? ui.mainFolio : `${ui.window} ${occupant.folio_window}`}
            </b></span>
          </div>
          {missing.length ? <p className="mt-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">{ui.missing}: {missing.join(", ")}</p> : null}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button asChild size="sm" variant="secondary"><Link href={`/guests?selected=${occupant.guest_id}`}>{ui.openProfile}</Link></Button>
          {card ? (
            <Button asChild size="sm" variant="secondary"><Link href={`/reservations/${reservationId}/registration?card=${card.id}`}>{ui.openGuestCard}</Link></Button>
          ) : (
            <form action={createGuestCardForStayGuestAction}>
              <input type="hidden" name="stay_guest_id" value={occupant.id} />
              <input type="hidden" name="return_to" value={returnTo} />
              <Button type="submit" size="sm" variant="secondary">{ui.createGuestCard}</Button>
            </form>
          )}
        </div>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <ActionForm action={setStayGuestPrimary} id={occupant.id} returnTo={returnTo} label={ui.setPrimary} disabled={occupant.role === "PRIMARY"} />
        <ActionForm action={markStayGuestArrived} id={occupant.id} returnTo={returnTo} label={ui.markArrived} disabled={occupant.occupant_status === "IN_HOUSE"} />
        <ActionForm action={markStayGuestDeparted} id={occupant.id} returnTo={returnTo} label={ui.markDeparted} disabled={occupant.occupant_status === "DEPARTED"} />
        {card ? <ActionForm action={completeGuestCard} id={card.id} returnTo={returnTo} label={ui.completeCard} disabled={card.completion_status !== "DRAFT" || missing.length > 0} /> : null}
        {card ? <ActionForm action={verifyGuestCard} id={card.id} returnTo={returnTo} label={ui.verifyCard} disabled={card.completion_status === "VERIFIED"} /> : null}
        <form action={assignStayGuestFolioWindow} className="flex gap-1">
          <input type="hidden" name="id" value={occupant.id} />
          <input type="hidden" name="return_to" value={returnTo} />
          <select name="folio_window" defaultValue={occupant.folio_window} className="h-9 rounded-lg border bg-white px-2 text-xs">
            <option value="main">{ui.mainFolio}</option>
            {["A", "B", "C"].map(window => <option key={window} value={window}>{ui.window} {window}</option>)}
          </select>
          <Button type="submit" size="sm" variant="ghost">{ui.assignFolio}</Button>
        </form>
        <ActionForm action={removeStayGuest} id={occupant.id} returnTo={returnTo} label={ui.remove} danger />
      </div>
    </div>
  );
}

function AddGuestPanel({
  roomStay, guests, returnTo, ui,
}: { roomStay: CurrentRoomStay; guests: any[]; returnTo: string; ui: RoomDetailStrings }) {
  return (
    <details className="rounded-2xl border border-dashed p-4">
      <summary className="cursor-pointer font-semibold">{ui.addGuest}</summary>
      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <form action={addExistingGuestToRoomStay} className="space-y-3 rounded-xl border p-3">
          <h3 className="font-medium">{ui.searchExisting}</h3>
          <input type="hidden" name="room_stay_id" value={roomStay.id} />
          <input type="hidden" name="return_to" value={returnTo} />
          <select name="guest_id" required className="h-10 w-full rounded-xl border bg-white px-3 text-sm">
            <option value="">{ui.selectGuest}</option>
            {guests.map(guest => <option key={guest.id} value={guest.id}>{formatGuestName(guest)} {guest.email ? `· ${guest.email}` : ""}</option>)}
          </select>
          <OccupantFields roomStay={roomStay} ui={ui} />
          <Button type="submit">{ui.addExisting}</Button>
        </form>
        <form action={createGuestAndAddToRoomStay} className="space-y-3 rounded-xl border p-3">
          <h3 className="font-medium">{ui.createNew}</h3>
          <input type="hidden" name="room_stay_id" value={roomStay.id} />
          <input type="hidden" name="return_to" value={returnTo} />
          <div className="grid gap-2 sm:grid-cols-2">
            <input name="first_name" placeholder={ui.firstName} className="h-10 rounded-xl border px-3 text-sm" />
            <input name="last_name" placeholder={ui.lastName} required className="h-10 rounded-xl border px-3 text-sm" />
            <input name="phone" placeholder={ui.phone} className="h-10 rounded-xl border px-3 text-sm" />
            <input name="email" type="email" placeholder={ui.email} className="h-10 rounded-xl border px-3 text-sm" />
            <input name="date_of_birth" type="date" className="h-10 rounded-xl border px-3 text-sm" />
            <CountrySelect name="nationality" label={ui.nationality} placeholder={ui.nationality} className="h-10 rounded-xl border bg-white px-3 text-sm" />
          </div>
          <OccupantFields roomStay={roomStay} ui={ui} />
          <Button type="submit">{ui.createAndAdd}</Button>
        </form>
      </div>
    </details>
  );
}

function OccupantFields({ roomStay, ui }: { roomStay: CurrentRoomStay; ui: RoomDetailStrings }) {
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      <select name="role" defaultValue="ACCOMPANYING" className="h-10 rounded-xl border bg-white px-3 text-sm">
        {Object.entries(ui.roles).map(([role, label]) => <option key={role} value={role}>{label}</option>)}
      </select>
      <input name="age_at_checkin" type="number" min="0" placeholder={ui.ageAtCheckin} className="h-10 rounded-xl border px-3 text-sm" />
      <input name="arrival_date" type="date" defaultValue={roomStay.check_in} min={roomStay.check_in} max={roomStay.check_out} className="h-10 rounded-xl border px-3 text-sm" />
      <input name="departure_date" type="date" defaultValue={roomStay.check_out} min={roomStay.check_in} max={roomStay.check_out} className="h-10 rounded-xl border px-3 text-sm" />
      <select name="folio_window" defaultValue="main" className="h-10 rounded-xl border bg-white px-3 text-sm">
        <option value="main">{ui.mainFolio}</option>
        {["A", "B", "C"].map(window => <option key={window} value={window}>{ui.window} {window}</option>)}
      </select>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="create_guest_card" value="true" defaultChecked />{ui.createGuestCardCheckbox}</label>
    </div>
  );
}

function ActionForm({ action, id, returnTo, label, disabled, danger }: {
  action: (formData: FormData) => void | Promise<void>;
  id: string; returnTo: string; label: string; disabled?: boolean; danger?: boolean;
}) {
  return (
    <form action={action}>
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="return_to" value={returnTo} />
      <Button type="submit" size="sm" variant="ghost" className={danger ? "text-rose-700 hover:text-rose-800" : undefined} disabled={disabled}>{label}</Button>
    </form>
  );
}

function Info({ label, value, href }: { label: string; value: string; href?: string }) {
  const content = href
    ? <Link href={href} className="font-semibold text-blue-700 hover:underline">{value}</Link>
    : <span className="font-semibold">{value}</span>;
  return <div className="rounded-xl border bg-slate-50 p-3"><p className="text-xs font-semibold uppercase text-muted-foreground">{label}</p><p>{content}</p></div>;
}
