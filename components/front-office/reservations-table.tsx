import Link from "next/link";
import { addReservationGuest, changeReservationStatus, deleteReservation, removeReservationGuest } from "@/server/actions/reservations";
import { Button } from "@/components/ui/button";
import { ConfirmSubmit } from "@/components/ui/confirm-submit";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ReservationForm } from "@/components/front-office/reservation-form";
import { HousekeepingBadge, StatusBadge, formatGuestName, nights } from "@/components/front-office-utils";
import type { FrontOfficeGuest, FrontOfficeReservation, ReservationFilter, ReservationSort } from "@/lib/front-office/metrics";
import type { ReservationStatus } from "@/types/domain";

const transitions: Record<ReservationStatus, ReservationStatus[]> = { inquiry: ["confirmed", "cancelled"], confirmed: ["checked_in", "cancelled", "no_show"], checked_in: ["checked_out"], checked_out: [], cancelled: [], no_show: [] };
// Action buttons read as verbs ("Confirm") not states ("Confirmed").
const statusActionLabels: Record<ReservationStatus, string> = { inquiry: "Reopen", confirmed: "Confirm", checked_in: "Check In", checked_out: "Check Out", cancelled: "Cancel", no_show: "No-Show" };
function selectedHref(id: string, filter: ReservationFilter, sort: ReservationSort, q: string) {
  const params = new URLSearchParams({ selected: id });
  if (filter !== "all") params.set("filter", filter);
  if (sort !== "arrival") params.set("sort", sort);
  if (q) params.set("q", q);
  return `/reservations?${params.toString()}`;
}
const filterTabs: { value: ReservationFilter; label: string }[] = [{ value: "all", label: "All" }, { value: "arrivals", label: "Today arrivals" }, { value: "departures", label: "Today departures" }, { value: "in_house", label: "In House" }, { value: "future", label: "Future arrivals" }, { value: "checked_out", label: "Checked out" }, { value: "cancelled", label: "Cancelled" }, { value: "no_show", label: "No Show" }];

export function ReservationCenter({ reservations, allReservations, rooms, guests, filter, sort, q, page, pageCount, total, selected }: { reservations: FrontOfficeReservation[]; allReservations: FrontOfficeReservation[]; rooms: { id: string; number: string; housekeeping_status: string }[]; guests: FrontOfficeGuest[]; filter: ReservationFilter; sort: ReservationSort; q: string; page: number; pageCount: number; total: number; selected?: FrontOfficeReservation }) {
  return <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_24rem]"><div className="space-y-4"><ReservationFilters filter={filter} sort={sort} q={q} /><Card className="overflow-hidden"><div className="overflow-auto"><table className="min-w-[1180px] w-full text-sm"><thead className="sticky top-0 z-10 bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500"><tr>{["Status", "Arrival", "Departure", "Room", "Guest", "Nights", "Adults", "Children", "Housekeeping", "Actions"].map((heading) => <th key={heading} className="border-b px-3 py-3 font-semibold">{heading}</th>)}</tr></thead><tbody>{reservations.map((reservation) => <ReservationRow key={reservation.id} reservation={reservation} filter={filter} sort={sort} q={q} />)}</tbody></table></div>{!reservations.length ? <p className="p-6 text-sm text-muted-foreground">No reservations match this view.</p> : null}<div className="flex items-center justify-between border-t bg-slate-50 px-4 py-3 text-sm"><span>{total} reservations · Page {page} of {pageCount}</span><div className="flex gap-2"><Button asChild variant="secondary" size="sm" aria-disabled={page <= 1}><Link href={pageHref({ page: Math.max(1, page - 1), filter, sort, q })}>Previous</Link></Button><Button asChild variant="secondary" size="sm" aria-disabled={page >= pageCount}><Link href={pageHref({ page: Math.min(pageCount, page + 1), filter, sort, q })}>Next</Link></Button></div></div></Card><Card id="new-reservation"><CardHeader><CardTitle>New reservation</CardTitle><CardDescription>Server Actions still perform validation, availability pre-checks, and status workflow protection.</CardDescription></CardHeader><CardContent><ReservationForm rooms={rooms} guests={guests} submitLabel="Create reservation" /></CardContent></Card></div><ReservationSidePanel reservation={selected} allReservations={allReservations} rooms={rooms} guests={guests} /></div>;
}

function ReservationFilters({ filter, sort, q }: { filter: ReservationFilter; sort: ReservationSort; q: string }) {
  return <Card><CardContent className="space-y-4 pt-6"><form className="grid gap-3 lg:grid-cols-[1fr_auto_auto]"><input type="hidden" name="filter" value={filter} /><input name="q" defaultValue={q} placeholder="Guest, room, reservation ID, email, phone, status" className="h-10 rounded-xl border px-3 text-sm" /><select name="sort" defaultValue={sort} className="h-10 rounded-xl border bg-white px-3 text-sm"><option value="arrival">Arrival</option><option value="departure">Departure</option><option value="guest">Guest</option><option value="room">Room</option><option value="status">Status</option></select><Button type="submit">Search</Button></form><div className="flex flex-wrap gap-2">{filterTabs.map((tab) => <Button key={tab.value} asChild variant={filter === tab.value ? "default" : "secondary"} size="sm"><Link href={filterHref(tab.value, sort, q)}>{tab.label}</Link></Button>)}</div></CardContent></Card>;
}

function ReservationRow({ reservation, filter, sort, q }: { reservation: FrontOfficeReservation; filter: ReservationFilter; sort: ReservationSort; q: string }) {
  const href = selectedHref(reservation.id, filter, sort, q);
  return <tr className="border-b hover:bg-blue-50/40"><td className="px-3 py-3"><StatusBadge status={reservation.status} /></td><td className="px-3 py-3">{reservation.check_in}</td><td className="px-3 py-3">{reservation.check_out}</td><td className="px-3 py-3 font-semibold">{reservation.rooms?.number ?? "—"}</td><td className="px-3 py-3"><Link href={href} className="font-medium text-blue-700 hover:underline">{formatGuestName(reservation.guests)}</Link><div className="text-xs text-muted-foreground">{reservation.guests?.email ?? reservation.guests?.phone ?? `ID ${reservation.id.slice(0, 8)}`}</div></td><td className="px-3 py-3">{nights(reservation.check_in, reservation.check_out)}</td><td className="px-3 py-3">{reservation.adults}</td><td className="px-3 py-3">{reservation.children}</td><td className="px-3 py-3">{reservation.rooms ? <HousekeepingBadge status={reservation.rooms.housekeeping_status} /> : "—"}</td><td className="px-3 py-3"><div className="flex flex-wrap gap-2"><StatusActions reservation={reservation} /><Button asChild size="sm" variant="secondary"><Link href={href}>Edit</Link></Button><form action={deleteReservation}><input type="hidden" name="id" value={reservation.id} /><ConfirmSubmit size="sm" variant="secondary" message="Delete this reservation permanently? Cancelled reservations are normally kept for history — use Cancel instead unless this was created by mistake.">Delete</ConfirmSubmit></form></div></td></tr>;
}

function StatusActions({ reservation }: { reservation: FrontOfficeReservation }) {
  const allowed = transitions[reservation.status];
  if (!allowed.length) return <span className="rounded-xl bg-muted px-3 py-2 text-xs text-muted-foreground">Final</span>;
  return <>{allowed.map((status) => <form key={status} action={changeReservationStatus}><input type="hidden" name="id" value={reservation.id} /><input type="hidden" name="status" value={status} /><Button type="submit" size="sm" variant={status === "cancelled" || status === "no_show" ? "secondary" : "default"}>{statusActionLabels[status]}</Button></form>)}</>;
}

function ReservationSidePanel({ reservation, allReservations, rooms, guests }: { reservation?: FrontOfficeReservation; allReservations: FrontOfficeReservation[]; rooms: { id: string; number: string; housekeeping_status: string }[]; guests: FrontOfficeGuest[] }) {
  if (!reservation) return <aside className="rounded-2xl border bg-white p-5 text-sm text-muted-foreground shadow-soft">Select a reservation to review and edit details.</aside>;
  return <aside className="sticky top-6 h-fit space-y-4 rounded-2xl border bg-white p-5 shadow-soft"><div><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Reservation workspace</p><h2 className="text-xl font-bold">{formatGuestName(reservation.guests)}</h2><p className="text-sm text-muted-foreground">Room {reservation.rooms?.number ?? "—"} · {reservation.check_in} → {reservation.check_out}</p></div><StatusBadge status={reservation.status} /><ReservationForm compact id={`reservation-form-${reservation.id}`} rooms={rooms} guests={guests} reservation={reservation} submitLabel="Save reservation" /><AdditionalGuests reservation={reservation} guests={guests} /><div className="rounded-xl border bg-slate-50 p-3 text-sm"><p className="font-semibold">Reservation details</p><p className="mt-1 text-muted-foreground">ID {reservation.id.slice(0, 8)} · Source Direct · Balance €0.00</p><p className="mt-1 text-muted-foreground">{allReservations.filter((item) => item.primary_guest_id === reservation.primary_guest_id).length} reservation(s) for this primary guest in the loaded data.</p></div></aside>;
}

function AdditionalGuests({ reservation, guests }: { reservation: FrontOfficeReservation; guests: FrontOfficeGuest[] }) {
  const assigned = new Set([reservation.primary_guest_id, ...(reservation.reservation_guests ?? []).map((guest) => guest.guest_id)]);
  return <div className="rounded-xl border p-3"><h3 className="font-semibold">Additional guests</h3><div className="mt-2 flex flex-wrap gap-2">{reservation.reservation_guests?.length ? reservation.reservation_guests.map((entry) => <form key={entry.guest_id} action={removeReservationGuest} className="flex items-center gap-2 rounded-full bg-muted px-3 py-1 text-sm"><input type="hidden" name="reservation_id" value={reservation.id} /><input type="hidden" name="guest_id" value={entry.guest_id} /><span>{formatGuestName(entry.guests)}</span><button className="font-semibold" type="submit" aria-label={`Remove ${formatGuestName(entry.guests)} from reservation`}>×</button></form>) : <p className="text-sm text-muted-foreground">No additional guests assigned.</p>}</div><form action={addReservationGuest} className="mt-3 flex flex-col gap-2"><input type="hidden" name="reservation_id" value={reservation.id} /><select name="guest_id" required className="h-10 rounded-xl border bg-white px-3 text-sm"><option value="">Add guest</option>{guests.filter((guest) => !assigned.has(guest.id)).map((guest) => <option key={guest.id} value={guest.id}>{formatGuestName(guest)}</option>)}</select><Button type="submit" variant="secondary">Add guest</Button></form></div>;
}

function filterHref(filter: ReservationFilter, sort: ReservationSort, q: string) {
  const params = new URLSearchParams({ filter, sort, page: "1" });
  if (q) params.set("q", q);
  return `/reservations?${params.toString()}`;
}

function pageHref({ page, filter, sort, q }: { page: number; filter: ReservationFilter; sort: ReservationSort; q: string }) {
  const params = new URLSearchParams({ page: String(page), filter, sort });
  if (q) params.set("q", q);
  return `/reservations?${params.toString()}`;
}
