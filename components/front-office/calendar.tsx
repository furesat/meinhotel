import Link from "next/link";
import {
  addDays,
  clampReservationToRange,
  formatDateHeader,
  formatRangeDate,
} from "@/lib/calendar/date-range";
import { cn } from "@/lib/utils";
import {
  StatusBadge,
  formatGuestName,
  nights,
  reservationStatusClasses,
} from "@/components/front-office-utils";
import { ReservationForm } from "@/components/front-office/reservation-form";
import {
  CalendarCellLayer,
  ReservationBarMenu,
  RoomCellMenu,
} from "@/components/front-office/calendar-interactions";
import { Button } from "@/components/ui/button";
import { assignReservationRoom } from "@/server/actions/reservations";
import { formatMoneyCents } from "@/lib/invoices/money";
import {
  normalizeDateInput,
  type FrontOfficeGuest,
  type FrontOfficeReservation,
  type FrontOfficeRoom,
} from "@/lib/front-office/metrics";
import type { Dictionary } from "@/lib/i18n";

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
  t: Dictionary;
  currency: string;
  folioBalances: Record<
    string,
    { paid: number; charges: number; refunds: number; balance: number }
  >;
  query: Record<string, string | string[] | undefined>;
};

const ROOM_COL = "clamp(7.25rem, 34vw, 13rem)";

export function CalendarWorkspace(props: CalendarProps) {
  const { t } = props;
  const statusFilter = String(props.query.status ?? "all");
  const shownReservations = filterCalendarReservations(
    props.reservations,
    statusFilter,
    props.today,
  );
  const reservationsByRoom = groupReservationsByRoom(shownReservations);
  const unassigned = shownReservations.filter(
    (reservation) => !reservation.room_id,
  );
  const selectedReservation = props.reservations.find(
    (reservation) => reservation.id === props.selectedReservationId,
  );
  const createRoom = props.rooms.find((room) => room.id === props.createRoomId);
  const drawerOpen = Boolean(selectedReservation || createRoom);
  const menuLabels = t.calendarMenu;
  const gridMinWidth = `calc(${ROOM_COL} + ${props.daysInView * 3.75}rem)`;
  return (
    <div className="relative">
      <div className="min-w-0 space-y-3">
        <CalendarToolbar
          visibleStart={props.visibleStart}
          visibleEnd={props.visibleEnd}
          today={props.today}
          daysInView={props.daysInView}
          query={props.query}
          t={t}
        />
        {props.query.forecast === "1" ? (
          <ForecastPanel
            rooms={props.rooms}
            reservations={shownReservations}
            dates={props.dates}
            today={props.today}
          />
        ) : null}
        {props.query.find === "1" ? (
          <FindAvailableRooms
            rooms={props.rooms}
            reservations={shownReservations}
            visibleStart={props.visibleStart}
            visibleEnd={props.visibleEnd}
            t={t}
          />
        ) : null}
        {props.query.unassigned === "1" ? (
          <UnassignedReservations
            reservations={unassigned}
            rooms={props.rooms}
            visibleStart={props.visibleStart}
            daysInView={props.daysInView}
            t={t}
          />
        ) : null}
        <div className="max-w-full overflow-hidden rounded-2xl border bg-white shadow-soft">
          <div className="overflow-x-auto overscroll-x-contain">
            <div
              style={{ minWidth: gridMinWidth }}
              className="max-w-none touch-pan-x"
            >
              <DateHeader
                dates={props.dates}
                today={props.today}
                daysInView={props.daysInView}
                t={t}
              />
              {(props.query.group === "type"
                ? groupRoomsByCategory(props.rooms)
                : groupRoomsIndividually(props.rooms)
              ).map((group) => (
                <CategoryGroup
                  key={group.key}
                  group={group}
                  reservationsByRoom={reservationsByRoom}
                  dates={props.dates}
                  today={props.today}
                  visibleStart={props.visibleStart}
                  visibleEnd={props.visibleEnd}
                  daysInView={props.daysInView}
                  hotelId={props.hotelId}
                  menuLabels={menuLabels}
                  t={t}
                  currency={props.currency}
                  folioBalances={props.folioBalances}
                />
              ))}
            </div>
          </div>
        </div>
      </div>
      {drawerOpen ? (
        <CalendarDrawer
          reservation={selectedReservation}
          createRoom={createRoom}
          createDate={props.createDate}
          createCheckOut={props.createCheckOut}
          rooms={props.rooms}
          guests={props.guests}
          returnTo={`/calendar?start=${props.visibleStart}&view=${props.daysInView}`}
          t={t}
        />
      ) : null}
    </div>
  );
}

function CalendarToolbar({
  visibleStart,
  visibleEnd,
  today,
  daysInView,
  query,
  t,
}: {
  visibleStart: string;
  visibleEnd: string;
  today: string;
  daysInView: number;
  query: Record<string, string | string[] | undefined>;
  t: Dictionary;
}) {
  const previousStart = addDays(visibleStart, -daysInView);
  const nextStart = addDays(visibleStart, daysInView);
  return (
    <div className="flex flex-col gap-3 rounded-2xl border bg-white p-4 shadow-soft xl:flex-row xl:items-center xl:justify-between">
      <div>
        <h2 className="text-lg font-semibold">{t.calendar.roomPlan}</h2>
        <p className="text-sm text-muted-foreground">
          {formatRangeDate(visibleStart)} –{" "}
          {formatRangeDate(addDays(visibleEnd, -1))}
        </p>
        <p className="mt-2 inline-flex rounded-full bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-700">
          {t.calendar.todayLabel}: {today}
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button asChild variant="secondary">
          <Link href={`/calendar?start=${previousStart}&view=${daysInView}`}>
            {t.common.previous}
          </Link>
        </Button>
        <Button asChild variant="ghost">
          <Link href={`/calendar?start=${today}&view=${daysInView}`}>
            {t.common.today}
          </Link>
        </Button>
        <Button asChild variant="secondary">
          <Link href={`/calendar?start=${nextStart}&view=${daysInView}`}>
            {t.common.next}
          </Link>
        </Button>
        {[3, 7, 14, 21, 31].map((view) => (
          <Button
            key={view}
            asChild
            variant={view === daysInView ? "default" : "secondary"}
          >
            <Link href={`/calendar?start=${visibleStart}&view=${view}`}>
              {view === 7 ? t.calendar.week : t.calendar.dayView(view)}
            </Link>
          </Button>
        ))}
      </div>
      <form
        className="grid gap-2 sm:grid-cols-[repeat(4,minmax(0,1fr))] xl:w-[44rem]"
        action="/calendar"
      >
        <input
          type="date"
          name="start"
          defaultValue={visibleStart}
          className="h-10 rounded-xl border px-3 text-sm"
        />
        <input type="hidden" name="view" value={daysInView} />
        <select
          name="status"
          defaultValue={String(query.status ?? "all")}
          className="h-10 rounded-xl border bg-white px-3 text-sm"
        >
          <option value="all">All / Alle</option>
          <option value="inquiry">Pending</option>
          <option value="confirmed">Confirmed</option>
          <option value="checked_in">In House</option>
          <option value="checked_out">Checked Out</option>
          <option value="arrivals">Arrivals Today</option>
          <option value="departures">Departures Today</option>
        </select>
        <Button type="submit" variant="secondary">
          Refresh
        </Button>
      </form>
      <div className="flex flex-wrap gap-2 text-xs">
        <Button
          asChild
          size="sm"
          variant={query.forecast === "1" ? "default" : "secondary"}
        >
          <Link
            href={`/calendar?start=${visibleStart}&view=${daysInView}&forecast=${query.forecast === "1" ? "0" : "1"}`}
          >
            Forecast
          </Link>
        </Button>
        <Button
          asChild
          size="sm"
          variant={query.group === "type" ? "default" : "secondary"}
        >
          <Link
            href={`/calendar?start=${visibleStart}&view=${daysInView}&group=${query.group === "type" ? "room" : "type"}`}
          >
            Group by room type
          </Link>
        </Button>
        <Button
          asChild
          size="sm"
          variant={query.unassigned === "1" ? "default" : "secondary"}
        >
          <Link
            href={`/calendar?start=${visibleStart}&view=${daysInView}&unassigned=${query.unassigned === "1" ? "0" : "1"}`}
          >
            Nicht zugewiesene anzeigen / Blokajsızları göster
          </Link>
        </Button>
        <Button
          asChild
          size="sm"
          variant={query.find === "1" ? "default" : "secondary"}
        >
          <Link
            href={`/calendar?start=${visibleStart}&view=${daysInView}&find=${query.find === "1" ? "0" : "1"}`}
          >
            Freie Zimmer suchen / Boş odaları bul
          </Link>
        </Button>
        <details className="rounded-xl border bg-white px-3 py-2">
          <summary className="cursor-pointer font-semibold">
            Room Plan Menu
          </summary>
          <div className="mt-2 grid gap-2 text-sm">
            <Link href="/reservations?selected=new">New Reservation</Link>
            <span>
              Special Days / Besondere Tage / Özel Günler: staged highlighted
              columns
            </span>
            <span>
              Color Legend / Renk Açıklamaları: status colors and balance colors
            </span>
            <span>
              Icon Legend / İkon Açıklamaları: ★ VIP, ⚠ warning, 🧹
              housekeeping, 💶 folio
            </span>
            <span>
              Room Plan Settings: default period, balances, icons, grouping,
              compact mode saved in future
            </span>
            <Link href="/reports/folio-operations">
              Daily Management Report
            </Link>
            <span>
              Quick Posting opens on reservation bars; direct sale TODO until
              standalone fiscal cash flow is ready.
            </span>
            <Link href="/front-cash">Frontkasse / Ön Kasa</Link>
          </div>
        </details>
      </div>
    </div>
  );
}

function DateHeader({
  dates,
  today,
  daysInView,
  t,
}: {
  dates: string[];
  today: string;
  daysInView: number;
  t: Dictionary;
}) {
  return (
    <div
      className="sticky top-0 z-20 grid border-b bg-card"
      style={{ gridTemplateColumns: `${ROOM_COL} 1fr` }}
    >
      <div className="sticky left-0 z-30 border-r bg-card p-3 text-xs font-semibold uppercase tracking-[0.18em] text-muted-foreground">
        {t.calendar.roomType}
      </div>
      <div
        className="grid"
        style={{ gridTemplateColumns: `repeat(${daysInView}, minmax(0, 1fr))` }}
      >
        {dates.map((date) => {
          const header = formatDateHeader(date);
          const weekend = isWeekend(date);
          return (
            <div
              key={date}
              className={cn(
                "border-r p-2 text-center text-xs",
                weekend && "bg-slate-50",
                date === today &&
                  "bg-blue-50 text-blue-900 ring-1 ring-inset ring-blue-200",
              )}
            >
              <div className="font-semibold">{header.weekday}</div>
              <div className="text-muted-foreground">{header.dayMonth}</div>
              {date === today ? (
                <div className="mt-0.5 text-[0.6rem] font-bold uppercase text-blue-700">
                  {t.calendar.todayLabel}
                </div>
              ) : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function CategoryGroup({
  group,
  reservationsByRoom,
  dates,
  today,
  visibleStart,
  visibleEnd,
  daysInView,
  hotelId,
  menuLabels,
  t,
  currency,
  folioBalances,
}: {
  group: RoomGroup;
  reservationsByRoom: Map<string, FrontOfficeReservation[]>;
  dates: string[];
  today: string;
  visibleStart: string;
  visibleEnd: string;
  daysInView: number;
  hotelId: string;
  menuLabels: Dictionary["calendarMenu"];
  t: Dictionary;
  currency: string;
  folioBalances: Record<
    string,
    { paid: number; charges: number; refunds: number; balance: number }
  >;
}) {
  const basePrice =
    group.rooms.find((room) => room.room_categories?.base_price_cents)
      ?.room_categories?.base_price_cents ?? null;
  const occupiedPerDay = dates.map(
    (date) =>
      group.rooms.filter((room) =>
        (reservationsByRoom.get(room.id) ?? []).some(
          (reservation) =>
            reservation.check_in <= date &&
            reservation.check_out > date &&
            ["confirmed", "checked_in"].includes(reservation.status),
        ),
      ).length,
  );
  return (
    <details open className="group">
      <summary
        className="sticky left-0 z-10 grid cursor-pointer border-b bg-slate-50 text-sm font-semibold"
        style={{ gridTemplateColumns: `${ROOM_COL} 1fr` }}
      >
        <span className="sticky left-0 z-20 border-r bg-slate-50 px-4 py-2">
          ▾ {group.label} ({group.rooms.length}) ·{" "}
          {basePrice !== null ? formatMoneyCents(basePrice, currency) : "—"}
        </span>
        <span
          className="grid"
          style={{
            gridTemplateColumns: `repeat(${daysInView}, minmax(0, 1fr))`,
          }}
        >
          {occupiedPerDay.map((count, index) => (
            <span
              key={`${group.key}-${dates[index]}`}
              className={cn(
                "border-r px-1 py-2 text-center text-xs text-muted-foreground",
                count > 0 && "font-semibold text-slate-700",
              )}
            >
              {count}/{group.rooms.length}
            </span>
          ))}
        </span>
      </summary>
      {group.rooms.map((room) => (
        <RoomCalendarRow
          key={room.id}
          room={room}
          reservations={reservationsByRoom.get(room.id) ?? []}
          dates={dates}
          today={today}
          visibleStart={visibleStart}
          visibleEnd={visibleEnd}
          daysInView={daysInView}
          hotelId={hotelId}
          menuLabels={menuLabels}
          t={t}
          currency={currency}
          folioBalances={folioBalances}
        />
      ))}
    </details>
  );
}

function RoomCalendarRow({
  room,
  reservations,
  dates,
  today,
  visibleStart,
  visibleEnd,
  daysInView,
  hotelId,
  menuLabels,
  t,
  currency,
  folioBalances,
}: {
  room: FrontOfficeRoom;
  reservations: FrontOfficeReservation[];
  dates: string[];
  today: string;
  visibleStart: string;
  visibleEnd: string;
  daysInView: number;
  hotelId: string;
  menuLabels: Dictionary["calendarMenu"];
  t: Dictionary;
  currency: string;
  folioBalances: Record<
    string,
    { paid: number; charges: number; refunds: number; balance: number }
  >;
}) {
  const { laneById, laneCount } = packReservationLanes(
    reservations,
    visibleStart,
    visibleEnd,
  );
  const rowHeight = Math.max(4, 1 + laneCount * 2.1);
  return (
    <div
      className={cn(
        "grid border-b last:border-b-0",
        room.housekeeping_status === "out_of_order" && "bg-rose-50/50",
      )}
      style={{
        gridTemplateColumns: `${ROOM_COL} 1fr`,
        minHeight: `${rowHeight}rem`,
      }}
    >
      <RoomCell room={room} hotelId={hotelId} menuLabels={menuLabels} />
      <div
        className="relative grid"
        style={{ gridTemplateColumns: `repeat(${daysInView}, minmax(0, 1fr))` }}
      >
        <CalendarCellLayer
          roomId={room.id}
          hotelId={hotelId}
          dates={dates}
          today={today}
          visibleStart={visibleStart}
          daysInView={daysInView}
          labels={menuLabels}
        />
        <div className="pointer-events-none absolute inset-0 px-0.5 py-1">
          {reservations.map((reservation) => (
            <ReservationBar
              key={reservation.id}
              reservation={reservation}
              room={room}
              visibleStart={visibleStart}
              visibleEnd={visibleEnd}
              lane={laneById.get(reservation.id) ?? 0}
              daysInView={daysInView}
              menuLabels={menuLabels}
              t={t}
              currency={currency}
              balance={folioBalances[reservation.id]?.balance ?? 0}
            />
          ))}
        </div>
      </div>
    </div>
  );
}

function ReservationBar({
  reservation,
  room,
  visibleStart,
  visibleEnd,
  lane,
  daysInView,
  menuLabels,
  t,
  currency,
  balance,
}: {
  reservation: FrontOfficeReservation;
  room: FrontOfficeRoom;
  visibleStart: string;
  visibleEnd: string;
  lane: number;
  daysInView: number;
  menuLabels: Dictionary["calendarMenu"];
  t: Dictionary;
  currency: string;
  balance: number;
}) {
  const range = clampReservationToRange(reservation, visibleStart, visibleEnd);
  if (!range) return null;
  // Half-day rendering: a stay starts at the middle of the arrival cell and ends
  // at the middle of the departure cell, mirroring the half-open [in, out) interval.
  const leftUnits = range.continuesFromLeft ? 0 : range.startIndex + 0.5;
  const rightUnits = range.continuesToRight
    ? daysInView
    : Math.min(range.endIndex + 0.5, daysInView);
  const widthUnits = Math.max(0.5, rightUnits - leftUnits);
  const leftPct = (leftUnits / daysInView) * 100;
  const widthPct = (widthUnits / daysInView) * 100;
  return (
    <ReservationBarMenu
      reservationId={reservation.id}
      status={reservation.status}
      guestName={formatGuestName(reservation.guests)}
      labels={menuLabels}
      visibleStart={visibleStart}
      daysInView={daysInView}
    >
      <Link
        href={`/reservations?selected=${reservation.id}`}
        className={cn(
          "pointer-events-auto absolute flex flex-col justify-center overflow-hidden rounded-lg border px-2 text-xs font-medium shadow-sm ring-1 ring-white/70 transition hover:z-10 hover:shadow-md focus:outline-none focus:ring-2 focus:ring-blue-600",
          reservationStatusClasses[reservation.status],
          (reservation.status === "cancelled" ||
            reservation.status === "no_show") &&
            "opacity-60",
          range.continuesFromLeft && "rounded-l-none",
          range.continuesToRight && "rounded-r-none",
        )}
        style={{
          left: `${leftPct}%`,
          width: `${widthPct}%`,
          top: `${lane * 2.1}rem`,
          height: "1.85rem",
        }}
        title={t.calendar.barTitle(
          formatGuestName(reservation.guests),
          room.number,
          reservation.check_in,
          reservation.check_out,
        )}
      >
        <span className="flex items-center gap-1 truncate leading-tight">
          {!range.continuesFromLeft ? (
            <span aria-hidden className="text-[0.6rem] opacity-70">
              ▶
            </span>
          ) : null}
          {reservation.guests?.vip ? (
            <span aria-label="VIP" className="text-[0.7rem] text-amber-500">
              ★
            </span>
          ) : null}
          {reservation.guests?.blacklist ||
          reservation.guests?.internal_warning ? (
            <span aria-label="warning" className="text-[0.7rem]">
              ⚠
            </span>
          ) : null}
          <span className="truncate">
            {formatGuestName(reservation.guests)}
          </span>
        </span>
        <span className="truncate text-[0.62rem] leading-tight opacity-80">
          {t.calendar.summary(
            nights(reservation.check_in, reservation.check_out),
            t.status[reservation.status],
          )}
          {" · "}
          {reservation.adults + reservation.children}
          {" · "}
          <span className={balance > 0 ? "text-red-700" : "text-emerald-700"}>
            {formatMoneyCents(balance, currency)}
          </span>
          {" "}
          <span aria-hidden>👤</span>
        </span>
      </Link>
    </ReservationBarMenu>
  );
}

function RoomCell({
  room,
  hotelId,
  menuLabels,
}: {
  room: FrontOfficeRoom;
  hotelId: string;
  menuLabels: Dictionary["calendarMenu"];
}) {
  return (
    <RoomCellMenu roomId={room.id} hotelId={hotelId} labels={menuLabels}>
      <div className="sticky left-0 z-10 flex h-full min-w-0 flex-col justify-center border-r bg-card p-2 sm:p-3">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="text-base font-semibold">{room.number}</div>
            <div className="mt-0.5 truncate text-xs text-muted-foreground">
              {room.room_categories?.code ??
                room.room_categories?.name ??
                "Room"}
              {room.floor ? ` · ${room.floor}` : ""}
            </div>
          </div>
          <span
            className="mt-1 h-2.5 w-2.5 shrink-0 rounded-full bg-emerald-500 data-[status=dirty]:bg-orange-500 data-[status=inspected]:bg-sky-500 data-[status=out_of_order]:bg-rose-500"
            data-status={room.housekeeping_status}
          />
        </div>
      </div>
    </RoomCellMenu>
  );
}

function CalendarDrawer({
  reservation,
  createRoom,
  createDate,
  createCheckOut,
  rooms,
  guests,
  returnTo,
  t,
}: {
  reservation?: FrontOfficeReservation;
  createRoom?: FrontOfficeRoom;
  createDate?: string;
  createCheckOut?: string;
  rooms: FrontOfficeRoom[];
  guests: FrontOfficeGuest[];
  returnTo?: string;
  t: Dictionary;
}) {
  const safeCreateDate = normalizeDateInput(createDate);
  const safeCheckOut = normalizeDateInput(
    createCheckOut,
    addDays(safeCreateDate, 1),
  );
  if (reservation)
    return (
      <aside className="fixed inset-0 z-30 flex h-dvh w-full flex-col overflow-y-auto overscroll-contain border-l bg-white p-5 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-2xl sm:inset-y-0 sm:right-0 sm:left-auto sm:top-14 sm:max-w-[26rem]">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              {t.calendar.drawerTitle}
            </p>
            <h2 className="text-xl font-bold">
              {formatGuestName(reservation.guests)}
            </h2>
          </div>
          <Button
            asChild
            variant="ghost"
            size="sm"
            href={returnTo ?? "/calendar"}
          >
            {t.common.close}
          </Button>
        </div>
        <div className="mt-4 space-y-3 text-sm">
          <StatusBadge status={reservation.status} />
          <Info
            label={t.calendar.stay}
            value={t.calendar.stayValue(
              reservation.check_in,
              reservation.check_out,
              nights(reservation.check_in, reservation.check_out),
            )}
          />
          <Info
            label={t.reservationForm.room}
            value={reservation.rooms?.number ?? t.common.none}
          />
          <Info
            label={t.calendar.occupancy}
            value={t.calendar.occupancyValue(
              reservation.adults,
              reservation.children,
            )}
          />
          <Info
            label={t.calendar.contact}
            value={
              reservation.guests?.email ??
              reservation.guests?.phone ??
              t.calendar.noContact
            }
          />
          <Info
            label={t.calendar.notes}
            value={reservation.notes || t.calendar.noNotes}
          />
          <Button asChild className="w-full">
            <Link href={`/reservations?selected=${reservation.id}`}>
              {t.calendar.openInCenter}
            </Link>
          </Button>
        </div>
      </aside>
    );
  if (createRoom)
    return (
      <aside className="fixed inset-0 z-30 flex h-dvh w-full flex-col overflow-y-auto overscroll-contain border-l bg-white p-5 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-2xl sm:inset-y-0 sm:right-0 sm:left-auto sm:top-14 sm:max-w-[26rem]">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              {t.calendar.createTitle}
            </p>
            <h2 className="text-xl font-bold">
              {t.reservationForm.room} {createRoom.number}
            </h2>
            <p className="text-sm text-muted-foreground">
              {t.calendar.arrivalLabel(safeCreateDate)}
            </p>
          </div>
          <Button
            asChild
            variant="ghost"
            size="sm"
            href={returnTo ?? "/calendar"}
          >
            {t.common.close}
          </Button>
        </div>
        <div className="mt-4">
          <ReservationForm
            compact
            rooms={rooms}
            guests={guests}
            defaults={{
              room_id: createRoom.id,
              check_in: safeCreateDate,
              check_out: safeCheckOut,
              adults: 1,
              children: 0,
              status: "confirmed",
            }}
            submitLabel={t.reservations.create}
            redirectTo={returnTo}
            t={t}
          />
        </div>
      </aside>
    );
  return null;
}

function Info({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border bg-slate-50 px-3 py-2">
      <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        {label}
      </p>
      <p className="font-medium text-foreground">{value}</p>
    </div>
  );
}

function isWeekend(date: string) {
  const day = new Date(`${date}T00:00:00.000Z`).getUTCDay();
  return day === 0 || day === 6;
}

type RoomGroup = { key: string; label: string; rooms: FrontOfficeRoom[] };
function groupRoomsByCategory(rooms: FrontOfficeRoom[]) {
  const groups = new Map<string, RoomGroup>();
  for (const room of rooms) {
    const key =
      room.room_categories?.code ??
      room.room_categories?.name ??
      "Uncategorized";
    const current = groups.get(key) ?? { key, label: key, rooms: [] };
    current.rooms.push(room);
    groups.set(key, current);
  }
  return Array.from(groups.values());
}

function groupReservationsByRoom(reservations: FrontOfficeReservation[]) {
  const grouped = new Map<string, FrontOfficeReservation[]>();
  for (const reservation of reservations)
    if (reservation.room_id) {
      grouped.set(reservation.room_id, [
        ...(grouped.get(reservation.room_id) ?? []),
        reservation,
      ]);
    }
  return grouped;
}

// Greedy interval partitioning: reservations that do not overlap within the
// visible window share the same lane, keeping room rows compact and readable.
function packReservationLanes(
  reservations: FrontOfficeReservation[],
  visibleStart: string,
  visibleEnd: string,
) {
  const ranges = reservations
    .map((reservation) => ({
      reservation,
      range: clampReservationToRange(reservation, visibleStart, visibleEnd),
    }))
    .filter(
      (
        entry,
      ): entry is {
        reservation: FrontOfficeReservation;
        range: NonNullable<typeof entry.range>;
      } => entry.range !== null,
    )
    .sort(
      (a, b) =>
        a.range.startIndex - b.range.startIndex ||
        a.range.endIndex - b.range.endIndex,
    );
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

function filterCalendarReservations(
  reservations: FrontOfficeReservation[],
  filter: string,
  today: string,
) {
  return reservations.filter((r) => {
    if (filter === "all") return true;
    if (filter === "arrivals") return r.check_in === today;
    if (filter === "departures") return r.check_out === today;
    return r.status === filter;
  });
}

function ForecastPanel({
  rooms,
  reservations,
  dates,
  today,
}: {
  rooms: FrontOfficeRoom[];
  reservations: FrontOfficeReservation[];
  dates: string[];
  today: string;
}) {
  const sellable = rooms.filter(
    (r) => r.housekeeping_status !== "out_of_order",
  ).length;
  return (
    <div className="grid gap-2 overflow-x-auto rounded-2xl border bg-white p-3 shadow-soft md:grid-cols-7">
      {dates.map((date) => {
        const occupiedIds = new Set(
          reservations
            .filter(
              (r) =>
                ["confirmed", "checked_in"].includes(r.status) &&
                r.room_id &&
                r.check_in <= date &&
                r.check_out > date,
            )
            .map((r) => r.room_id),
        );
        const arrivals = reservations.filter((r) => r.check_in === date).length;
        const departures = reservations.filter(
          (r) => r.check_out === date,
        ).length;
        const inHouse = reservations.filter(
          (r) =>
            r.status === "checked_in" &&
            r.check_in <= date &&
            r.check_out > date,
        ).length;
        const occ = occupiedIds.size;
        return (
          <details
            key={date}
            className={`min-w-36 rounded-xl border p-3 ${date === today ? "bg-blue-50" : "bg-slate-50"}`}
          >
            <summary className="cursor-pointer font-semibold">{date}</summary>
            <dl className="mt-2 grid gap-1 text-xs">
              <div>Occupied: {occ}</div>
              <div>Available: {Math.max(0, sellable - occ)}</div>
              <div>Arrivals: {arrivals}</div>
              <div>Departures: {departures}</div>
              <div>In-house: {inHouse}</div>
              <div>
                Occupancy: {sellable ? Math.round((occ / sellable) * 100) : 0}%
              </div>
            </dl>
          </details>
        );
      })}
    </div>
  );
}

function FindAvailableRooms({
  rooms,
  reservations,
  visibleStart,
  visibleEnd,
}: {
  rooms: FrontOfficeRoom[];
  reservations: FrontOfficeReservation[];
  visibleStart: string;
  visibleEnd: string;
  t: Dictionary;
}) {
  const available = rooms.filter(
    (room) =>
      room.housekeeping_status !== "out_of_order" &&
      !reservations.some(
        (r) =>
          r.room_id === room.id &&
          ["confirmed", "checked_in"].includes(r.status) &&
          r.check_in < visibleEnd &&
          r.check_out > visibleStart,
      ),
  );
  return (
    <details open className="rounded-2xl border border-blue-200 bg-blue-50 p-4">
      <summary className="cursor-pointer font-semibold">
        Freie Zimmer suchen / Boş odaları bul
      </summary>
      <form className="mt-3 grid gap-2 md:grid-cols-5">
        <input
          type="date"
          defaultValue={visibleStart}
          className="h-10 rounded-xl border px-3"
        />
        <input
          type="date"
          defaultValue={visibleEnd}
          className="h-10 rounded-xl border px-3"
        />
        <select className="h-10 rounded-xl border bg-white px-3">
          <option>Room type optional</option>
        </select>
        <input
          type="number"
          placeholder="Adults"
          className="h-10 rounded-xl border px-3"
        />
        <input
          type="number"
          placeholder="Children"
          className="h-10 rounded-xl border px-3"
        />
      </form>
      <div className="mt-3 grid gap-2 md:grid-cols-3">
        {available.map((room) => (
          <Link
            key={room.id}
            href={`/calendar?createRoomId=${room.id}&createDate=${visibleStart}`}
            className="rounded-xl border bg-white p-3 hover:border-blue-300"
          >
            <b>{room.number}</b>
            <p className="text-xs text-muted-foreground">
              {room.room_categories?.name ?? "—"} · {room.floor ?? "—"} ·{" "}
              {room.housekeeping_status}
            </p>
            {room.housekeeping_status !== "clean" ? (
              <p className="text-xs text-amber-700">Housekeeping warning</p>
            ) : null}
          </Link>
        ))}
      </div>
    </details>
  );
}

function UnassignedReservations({
  reservations,
  rooms,
  visibleStart,
  daysInView,
  t,
}: {
  reservations: FrontOfficeReservation[];
  rooms: FrontOfficeRoom[];
  visibleStart: string;
  daysInView: number;
  t: Dictionary;
}) {
  return (
    <details
      open
      className="rounded-2xl border border-amber-200 bg-amber-50 p-4"
    >
      <summary className="cursor-pointer font-semibold">
        Nicht zugewiesene anzeigen / Blokajsızları göster ({reservations.length}
        )
      </summary>
      <div className="mt-3 grid gap-2 md:grid-cols-2">
        {reservations.map((reservation) => (
          <form
            key={reservation.id}
            action={assignReservationRoom}
            className="grid gap-2 rounded-xl border bg-white p-3"
          >
            <input type="hidden" name="id" value={reservation.id} />
            <input
              type="hidden"
              name="return_to"
              value={`/calendar?start=${visibleStart}&view=${daysInView}&unassigned=1`}
            />
            <b>{formatGuestName(reservation.guests)}</b>
            <p className="text-xs text-muted-foreground">
              {reservation.check_in} → {reservation.check_out} ·{" "}
              {t.status[reservation.status]}
            </p>
            <select
              name="room_id"
              required
              className="h-10 rounded-xl border bg-white px-3"
            >
              <option value="">Assign room / Zimmer zuweisen / Oda ata</option>
              {rooms.map((room) => (
                <option key={room.id} value={room.id}>
                  {room.number} ·{" "}
                  {room.room_categories?.code ??
                    room.room_categories?.name ??
                    ""}
                </option>
              ))}
            </select>
            <Button type="submit" size="sm">
              Assign
            </Button>
            <p className="text-xs text-muted-foreground">
              Drag to room/date is represented by this safe assignment selector
              until browser drag persistence is hardened.
            </p>
          </form>
        ))}
      </div>
    </details>
  );
}

function groupRoomsIndividually(rooms: FrontOfficeRoom[]) {
  return rooms.map((room) => ({
    key: room.id,
    label: `Room ${room.number}`,
    rooms: [room],
  }));
}
