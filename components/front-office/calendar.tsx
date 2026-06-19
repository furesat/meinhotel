import Link from "next/link";
import { addDays, clampReservationToRange, formatDateHeader, formatRangeDate } from "@/lib/calendar/date-range";
import { cn } from "@/lib/utils";
import { HousekeepingBadge, StatusBadge, formatGuestName, label, nights, reservationStatusClasses } from "@/components/front-office-utils";
import { ReservationForm } from "@/components/front-office/reservation-form";
import { CalendarCellLayer, ReservationBarMenu, RoomCellMenu } from "@/components/front-office/calendar-interactions";
import { Button } from "@/components/ui/button";
import { normalizeDateInput, type FrontOfficeGuest, type FrontOfficeReservation, type FrontOfficeRoom } from "@/lib/front-office/metrics";
import type { ReservationStatus } from "@/types/domain";

type CalendarProps = {
  rooms: FrontOfficeRoom[];
  reservations: FrontOfficeReservation[];
  guests: FrontOfficeGuest[];
  dates: string[];
  today: string;
  visibleStart: string;
  visibleEnd: string;
  daysInView: number;
  selectedReservationId?: string;
  createRoomId?: string;
  createDate?: string;
  createCheckOut?: string;
  hotelId: string;
};

export function CalendarWorkspace(props: CalendarProps) {
  const reservationsByRoom = groupReservationsByRoom(props.reservations);
  const selectedReservation = props.reservations.find((reservation) => reservation.id === props.selectedReservationId);
  const createRoom = props.rooms.find((room) => room.id === props.createRoomId);
  return <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_24rem]">
    <div className="space-y-4 overflow-hidden">
      <CalendarToolbar visibleStart={props.visibleStart} visibleEnd={props.visibleEnd} today={props.today} daysInView={props.daysInView} />
      <div className="overflow-hidden rounded-2xl border bg-white shadow-soft"><div className="overflow-x-auto"><div className="min-w-max" style={{ "--date-column-width": "7rem" } as React.CSSProperties}>
        <DateHeader dates={props.dates} today={props.today} daysInView={props.daysInView} />
        {groupRoomsByCategory(props.rooms).map((group) => <CategoryGroup key={group.key} group={group} reservationsByRoom={reservationsByRoom} dates={props.dates} today={props.today} visibleStart={props.visibleStart} visibleEnd={props.visibleEnd} daysInView={props.daysInView} hotelId={props.hotelId} />)}
      </div></div></div>
    </div>
    <CalendarDrawer reservation={selectedReservation} createRoom={createRoom} createDate={props.createDate} createCheckOut={props.createCheckOut} rooms={props.rooms} guests={props.guests} returnTo={`/calendar?start=${props.visibleStart}&view=${props.daysInView}`} />
  </div>;
}

function CalendarToolbar({ visibleStart, visibleEnd, today, daysInView }: { visibleStart: string; visibleEnd: string; today: string; daysInView: number }) {
  const previousStart = addDays(visibleStart, -daysInView);
  const nextStart = addDays(visibleStart, daysInView);
  return <div className="flex flex-col gap-3 rounded-2xl border bg-white p-4 shadow-soft xl:flex-row xl:items-center xl:justify-between"><div><h2 className="text-lg font-semibold">Room Plan</h2><p className="text-sm text-muted-foreground">{formatRangeDate(visibleStart)} – {formatRangeDate(addDays(visibleEnd, -1))}</p></div><div className="flex flex-wrap gap-2"><Button asChild variant="secondary"><Link href={`/calendar?start=${previousStart}&view=${daysInView}`}>Previous</Link></Button><Button asChild variant="ghost"><Link href={`/calendar?start=${today}&view=${daysInView}`}>Today</Link></Button><Button asChild variant="secondary"><Link href={`/calendar?start=${nextStart}&view=${daysInView}`}>Next</Link></Button>{[7, 14, 30].map((view) => <Button key={view} asChild variant={view === daysInView ? "default" : "secondary"}><Link href={`/calendar?start=${visibleStart}&view=${view}`}>{view === 7 ? "Week" : `${view}-day`}</Link></Button>)}</div></div>;
}

function DateHeader({ dates, today, daysInView }: { dates: string[]; today: string; daysInView: number }) {
  return <div className="sticky top-0 z-20 grid border-b bg-card" style={{ gridTemplateColumns: `14rem repeat(${daysInView}, var(--date-column-width))` }}><div className="sticky left-0 z-30 border-r bg-card p-4 text-xs font-semibold uppercase tracking-[0.18em] text-muted-foreground">Room / Type</div>{dates.map((date) => { const header = formatDateHeader(date); return <div key={date} className={cn("border-r p-3 text-center text-sm", date === today && "bg-blue-50 text-blue-900 ring-1 ring-inset ring-blue-200")}><div className="font-semibold">{header.weekday}</div><div className="text-muted-foreground">{header.dayMonth}</div>{date === today ? <div className="mt-1 text-[0.65rem] font-bold uppercase text-blue-700">Today</div> : null}</div>; })}</div>;
}

function CategoryGroup({ group, reservationsByRoom, dates, today, visibleStart, visibleEnd, daysInView, hotelId }: { group: RoomGroup; reservationsByRoom: Map<string, FrontOfficeReservation[]>; dates: string[]; today: string; visibleStart: string; visibleEnd: string; daysInView: number; hotelId: string }) {
  const occupiedPerDay = dates.map((date) => group.rooms.filter((room) => (reservationsByRoom.get(room.id) ?? []).some((reservation) => reservation.check_in <= date && reservation.check_out > date && ["confirmed", "checked_in"].includes(reservation.status))).length);
  return <details open className="group"><summary className="sticky left-0 z-10 grid cursor-pointer border-b bg-slate-50 text-sm font-semibold" style={{ gridTemplateColumns: `14rem repeat(${daysInView}, var(--date-column-width))` }}><span className="sticky left-0 z-20 border-r bg-slate-50 px-4 py-2">▾ {group.label} ({group.rooms.length})</span>{occupiedPerDay.map((count, index) => <span key={`${group.key}-${dates[index]}`} className="border-r px-2 py-2 text-center text-xs text-muted-foreground">{count}/{group.rooms.length}</span>)}</summary>{group.rooms.map((room) => <RoomCalendarRow key={room.id} room={room} reservations={reservationsByRoom.get(room.id) ?? []} dates={dates} today={today} visibleStart={visibleStart} visibleEnd={visibleEnd} daysInView={daysInView} hotelId={hotelId} />)}</details>;
}

function RoomCalendarRow({ room, reservations, dates, today, visibleStart, visibleEnd, daysInView, hotelId }: { room: FrontOfficeRoom; reservations: FrontOfficeReservation[]; dates: string[]; today: string; visibleStart: string; visibleEnd: string; daysInView: number; hotelId: string }) {
  const { laneById, laneCount } = packReservationLanes(reservations, visibleStart, visibleEnd);
  const rowHeight = Math.max(6, 4.75 + laneCount * 1.85);
  return <div className={cn("grid border-b last:border-b-0", room.housekeeping_status === "out_of_order" && "bg-red-50/60")} style={{ gridTemplateColumns: `14rem repeat(${daysInView}, var(--date-column-width))`, minHeight: `${rowHeight}rem` }}><RoomCell room={room} hotelId={hotelId} /><div className="relative grid" style={{ gridColumn: `span ${daysInView}`, gridTemplateColumns: `repeat(${daysInView}, var(--date-column-width))` }}><CalendarCellLayer roomId={room.id} hotelId={hotelId} dates={dates} today={today} visibleStart={visibleStart} daysInView={daysInView} /><div className="pointer-events-none absolute inset-x-0 top-3 grid gap-y-2 px-1" style={{ gridTemplateColumns: `repeat(${daysInView}, var(--date-column-width))` }}>{reservations.map((reservation) => <ReservationBar key={reservation.id} reservation={reservation} room={room} visibleStart={visibleStart} visibleEnd={visibleEnd} lane={laneById.get(reservation.id) ?? 0} daysInView={daysInView} />)}</div></div></div>;
}

function ReservationBar({ reservation, room, visibleStart, visibleEnd, lane, daysInView }: { reservation: FrontOfficeReservation; room: FrontOfficeRoom; visibleStart: string; visibleEnd: string; lane: number; daysInView: number }) {
  const range = clampReservationToRange(reservation, visibleStart, visibleEnd);
  if (!range) return null;
  const arrivalMarker = reservation.check_in >= visibleStart && reservation.check_in < visibleEnd;
  const departureMarker = reservation.check_out > visibleStart && reservation.check_out <= visibleEnd;
  return <ReservationBarMenu reservationId={reservation.id} status={reservation.status}><Link href={`/calendar?start=${visibleStart}&view=${daysInView}&reservationId=${reservation.id}`} className={cn("pointer-events-auto relative mx-1 overflow-hidden rounded-xl border px-3 py-2 text-xs font-medium shadow-sm transition hover:-translate-y-0.5 hover:shadow-md", reservationStatusClasses[reservation.status], range.continuesFromLeft && "rounded-l-sm before:absolute before:left-1 before:top-1/2 before:-translate-y-1/2 before:content-['‹']", range.continuesToRight && "rounded-r-sm after:absolute after:right-1 after:top-1/2 after:-translate-y-1/2 after:content-['›']")} style={{ gridColumn: `${range.startIndex + 1} / span ${range.span}`, gridRow: lane + 1 }} title={`${formatGuestName(reservation.guests)} · Room ${room.number} · ${reservation.check_in} → ${reservation.check_out}`}><span className="flex items-center gap-1 truncate">{arrivalMarker ? <span aria-label="Arrival" className="text-[0.65rem]">▶</span> : null}<span className="truncate">{formatGuestName(reservation.guests)}</span>{departureMarker ? <span aria-label="Departure" className="text-[0.65rem]">◀</span> : null}</span><span className="block truncate text-[0.68rem] opacity-80">{nights(reservation.check_in, reservation.check_out)}N · {label(reservation.status)}</span></Link></ReservationBarMenu>;
}

function RoomCell({ room, hotelId }: { room: FrontOfficeRoom; hotelId: string }) {
  return <RoomCellMenu roomId={room.id} hotelId={hotelId}><div className="sticky left-0 z-10 border-r bg-card p-4"><div className="flex items-start justify-between gap-2"><div><div className="text-lg font-semibold">{room.number}</div><div className="mt-1 text-xs text-muted-foreground">{room.room_categories?.code ?? room.room_categories?.name ?? "Room"}{room.floor ? ` · Floor ${room.floor}` : ""}</div></div><span className="h-3 w-3 rounded-full bg-emerald-500 data-[status=dirty]:bg-orange-500 data-[status=inspected]:bg-sky-500 data-[status=out_of_order]:bg-rose-500" data-status={room.housekeeping_status} /></div><div className="mt-3"><HousekeepingBadge status={room.housekeeping_status} /></div></div></RoomCellMenu>;
}

function CalendarDrawer({ reservation, createRoom, createDate, createCheckOut, rooms, guests, returnTo }: { reservation?: FrontOfficeReservation; createRoom?: FrontOfficeRoom; createDate?: string; createCheckOut?: string; rooms: FrontOfficeRoom[]; guests: FrontOfficeGuest[]; returnTo?: string }) {
  const safeCreateDate = normalizeDateInput(createDate);
  const safeCheckOut = normalizeDateInput(createCheckOut, addDays(safeCreateDate, 1));
  if (reservation) return <aside className="sticky top-6 h-fit rounded-2xl border bg-white p-5 shadow-soft"><div className="flex items-start justify-between gap-3"><div><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Reservation drawer</p><h2 className="text-xl font-bold">{formatGuestName(reservation.guests)}</h2></div><Button asChild variant="ghost" size="sm"><Link href="/calendar">Close</Link></Button></div><div className="mt-4 space-y-3 text-sm"><StatusBadge status={reservation.status as ReservationStatus} /><Info label="Room" value={reservation.rooms?.number ?? "—"} /><Info label="Stay" value={`${reservation.check_in} → ${reservation.check_out} · ${nights(reservation.check_in, reservation.check_out)} nights`} /><Info label="Occupancy" value={`${reservation.adults} adults · ${reservation.children} children`} /><Info label="Contact" value={reservation.guests?.email ?? reservation.guests?.phone ?? "No contact saved"} /><Info label="Notes" value={reservation.notes || "No notes"} /><Button asChild className="w-full"><Link href={`/reservations?selected=${reservation.id}`}>Open in Reservation Center</Link></Button></div></aside>;
  if (createRoom) return <aside className="sticky top-6 h-fit rounded-2xl border bg-white p-5 shadow-soft"><div className="flex items-start justify-between gap-3"><div><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Create from room plan</p><h2 className="text-xl font-bold">Room {createRoom.number}</h2><p className="text-sm text-muted-foreground">Arrival {safeCreateDate}</p></div><Button asChild variant="ghost" size="sm"><Link href="/calendar">Close</Link></Button></div><div className="mt-4"><ReservationForm compact rooms={rooms} guests={guests} defaults={{ room_id: createRoom.id, check_in: safeCreateDate, check_out: safeCheckOut, adults: 1, children: 0, status: "confirmed" }} submitLabel="Create reservation" redirectTo={returnTo} /></div></aside>;
  return <aside className="sticky top-6 h-fit rounded-2xl border bg-white p-5 text-sm text-muted-foreground shadow-soft"><p className="font-semibold text-foreground">Front Office actions</p><p className="mt-2">Click an empty cell to create a reservation with the room and arrival date prefilled. Click a reservation bar to review its drawer.</p></aside>;
}

function Info({ label, value }: { label: string; value: string }) {
  return <div className="rounded-xl border bg-slate-50 px-3 py-2"><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{label}</p><p className="font-medium text-foreground">{value}</p></div>;
}

type RoomGroup = { key: string; label: string; rooms: FrontOfficeRoom[] };
function groupRoomsByCategory(rooms: FrontOfficeRoom[]) {
  const groups = new Map<string, RoomGroup>();
  for (const room of rooms) {
    const key = room.room_categories?.code ?? room.room_categories?.name ?? "Uncategorized";
    const current = groups.get(key) ?? { key, label: key, rooms: [] };
    current.rooms.push(room);
    groups.set(key, current);
  }
  return Array.from(groups.values());
}

function groupReservationsByRoom(reservations: FrontOfficeReservation[]) {
  const grouped = new Map<string, FrontOfficeReservation[]>();
  for (const reservation of reservations) grouped.set(reservation.room_id, [...(grouped.get(reservation.room_id) ?? []), reservation]);
  return grouped;
}

// Greedy interval partitioning: reservations that do not overlap within the
// visible window share the same lane, keeping room rows compact and readable.
function packReservationLanes(reservations: FrontOfficeReservation[], visibleStart: string, visibleEnd: string) {
  const ranges = reservations
    .map((reservation) => ({ reservation, range: clampReservationToRange(reservation, visibleStart, visibleEnd) }))
    .filter((entry): entry is { reservation: FrontOfficeReservation; range: NonNullable<typeof entry.range> } => entry.range !== null)
    .sort((a, b) => a.range.startIndex - b.range.startIndex || a.range.endIndex - b.range.endIndex);
  const laneEnds: number[] = [];
  const laneById = new Map<string, number>();
  for (const { reservation, range } of ranges) {
    let lane = laneEnds.findIndex((end) => end <= range.startIndex);
    if (lane === -1) {
      lane = laneEnds.length;
      laneEnds.push(range.endIndex);
    } else {
      laneEnds[lane] = range.endIndex;
    }
    laneById.set(reservation.id, lane);
  }
  return { laneById, laneCount: Math.max(1, laneEnds.length) };
}
