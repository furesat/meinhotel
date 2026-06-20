"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ArrowUpDown, ChevronLeft, ChevronRight, SlidersHorizontal, Search, User, Mail, Phone, DoorOpen, AlertCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { HousekeepingPill, StatusPill } from "@/components/front-office/badges";
import {
  ReservationActionsButton,
  ReservationMenuItems,
} from "@/components/front-office/reservation-actions";
import { ContextMenu } from "@/components/front-office/calendar-interactions";
import { addDays } from "@/lib/calendar/date-range";
import {
  dateNights,
  filterReservations,
  guestDisplayName,
  searchReservations,
  type FrontOfficeReservation,
  type ReservationFilter,
  type ReservationSort,
} from "@/lib/front-office/metrics";
import type { HousekeepingStatus, ReservationStatus } from "@/types/domain";
import type { Dictionary } from "@/lib/i18n";

export type ReservationListLabels = {
  status: Record<ReservationStatus, string>;
  housekeeping: Record<HousekeepingStatus, string>;
  menu: Dictionary["calendarMenu"];
  headers: {
    status: string;
    arrival: string;
    departure: string;
    room: string;
    guest: string;
    nights: string;
    adults: string;
    children: string;
    housekeeping: string;
    actions: string;
  };
  sort: {
    arrival: string;
    departure: string;
    guest: string;
    room: string;
    status: string;
  };
  filters: Record<ReservationFilter, string>;
  search: string;
  searchPlaceholder: string;
  newReservation: string;
  noMatch: string;
  columns: string;
  reset: string;
  quick: {
    today: string;
    tomorrow: string;
    thisWeek: string;
    vip: string;
    repeat: string;
    dueOut: string;
  };
  stats: {
    total: string;
    arrivals: string;
    departures: string;
    inHouse: string;
    vip: string;
  };
  previous: string;
  next: string;
  filter: string;
};

type ColumnKey =
  | "status"
  | "arrival"
  | "departure"
  | "room"
  | "guest"
  | "nights"
  | "adults"
  | "children"
  | "housekeeping";
const PAGE_SIZE = 20;
const filterOrder: ReservationFilter[] = [
  "all",
  "arrivals",
  "departures",
  "in_house",
  "future",
  "checked_out",
  "cancelled",
  "no_show",
];
const sortableColumns: Record<ColumnKey, ReservationSort | null> = {
  status: "status",
  arrival: "arrival",
  departure: "departure",
  room: "room",
  guest: "guest",
  nights: null,
  adults: null,
  children: null,
  housekeeping: null,
};
const HIDDEN_COLS_KEY = "meinhotel_res_cols";

export function ReservationsList({
  reservations,
  today,
  selectedId,
  labels,
  initialFilter = "all",
}: {
  reservations: FrontOfficeReservation[];
  today: string;
  selectedId?: string;
  labels: ReservationListLabels;
  initialFilter?: ReservationFilter;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [menu, setMenu] = useState<{
    x: number;
    y: number;
    reservation: FrontOfficeReservation;
  } | null>(null);
  const [tab, setTab] = useState<ReservationFilter>(initialFilter);
  const [quick, setQuick] = useState<
    "" | "today" | "tomorrow" | "this_week" | "vip" | "repeat" | "due_out"
  >("");
  const [q, setQ] = useState("");
  const [roomFilter, setRoomFilter] = useState("");
  const [guestFilter, setGuestFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState<"" | ReservationStatus>("");
  const [sort, setSort] = useState<{ key: ReservationSort; dir: 1 | -1 }>({
    key: "arrival",
    dir: 1,
  });
  const [page, setPage] = useState(1);
  const [hidden, setHidden] = useState<Set<ColumnKey>>(new Set());
  const [showCols, setShowCols] = useState(false);

  useEffect(() => {
    const stored = window.localStorage.getItem(HIDDEN_COLS_KEY);
    if (stored) setHidden(new Set(JSON.parse(stored) as ColumnKey[]));
  }, []);
  useEffect(() => {
    setPage(1);
  }, [tab, quick, q, roomFilter, guestFilter, statusFilter]);

  function toggleColumn(key: ColumnKey) {
    setHidden((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      window.localStorage.setItem(HIDDEN_COLS_KEY, JSON.stringify([...next]));
      return next;
    });
  }

  function applySort(key: ColumnKey) {
    const sortKey = sortableColumns[key];
    if (!sortKey) return;
    setSort((prev) =>
      prev.key === sortKey
        ? { key: sortKey, dir: prev.dir === 1 ? -1 : 1 }
        : { key: sortKey, dir: 1 },
    );
  }

  const rows = useMemo(() => {
    let list = filterReservations(reservations, tab, today);
    list = applyQuickFilter(list, quick, today, reservations);
    list = searchReservations(list, q);
    if (roomFilter.trim())
      list = list.filter((r) =>
        (r.rooms?.number ?? "")
          .toLowerCase()
          .includes(roomFilter.trim().toLowerCase()),
      );
    if (guestFilter.trim())
      list = list.filter((r) =>
        guestDisplayName(r.guests)
          .toLowerCase()
          .includes(guestFilter.trim().toLowerCase()),
      );
    if (statusFilter) list = list.filter((r) => r.status === statusFilter);
    return [...list].sort((a, b) => compare(a, b, sort.key) * sort.dir);
  }, [
    reservations,
    tab,
    quick,
    q,
    roomFilter,
    guestFilter,
    statusFilter,
    sort,
    today,
  ]);

  const stats = useMemo(
    () => ({
      total: reservations.length,
      arrivals: filterReservations(reservations, "arrivals", today).length,
      departures: filterReservations(reservations, "departures", today).length,
      inHouse: filterReservations(reservations, "in_house", today).length,
      vip: reservations.filter((reservation) => reservation.guests?.vip).length,
    }),
    [reservations, today],
  );

  const pageCount = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const safePage = Math.min(page, pageCount);
  const pageRows = rows.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);
  const columns = columnDefs(labels);
  const visible = columns.filter((column) => !hidden.has(column.key));

  const hrefFor = (id: string) => `/reservations?selected=${id}`;
  const openReservation = (id: string) => {
    startTransition(() => router.push(hrefFor(id)));
  };
  const prefetchReservation = (id: string) => {
    router.prefetch(hrefFor(id));
  };
  const openMenu = (event: React.MouseEvent, reservation: FrontOfficeReservation) => {
    event.preventDefault();
    setMenu({ x: event.clientX, y: event.clientY, reservation });
  };

  return (
    <div className="space-y-3">
      <Card>
        <CardContent className="space-y-3 p-3 sm:p-6">
          <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
            <div className="relative flex flex-1 items-center gap-2">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
              <input
                value={q}
                onChange={(event) => setQ(event.target.value)}
                placeholder={labels.searchPlaceholder}
                aria-label={labels.search}
                className="h-10 w-full max-w-md rounded-xl border px-9 text-sm"
              />
            </div>
            <div className="flex items-center gap-2">
              <div className="relative">
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => setShowCols((value) => !value)}
                >
                  <SlidersHorizontal className="h-4 w-4" aria-hidden="true" /> {labels.columns} ▾
                </Button>
                {showCols ? (
                  <>
                    <button
                      aria-label="close"
                      className="fixed inset-0 z-40 cursor-default"
                      onClick={() => setShowCols(false)}
                    />
                    <div className="absolute right-0 z-50 mt-1 grid w-52 gap-1 rounded-xl border bg-white p-2 text-sm shadow-xl">
                      {columns.map((column) => (
                        <label
                          key={column.key}
                          className="flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-muted"
                        >
                          <input
                            type="checkbox"
                            checked={!hidden.has(column.key)}
                            onChange={() => toggleColumn(column.key)}
                          />
                          {column.header}
                        </label>
                      ))}
                    </div>
                  </>
                ) : null}
              </div>
              <Button
                type="button"
                size="sm"
                onClick={() => router.push("/reservations?selected=new")}
              >
                + {labels.newReservation}
              </Button>
            </div>
          </div>
          <div className="grid grid-cols-5 gap-1 overflow-x-auto sm:gap-2">
            {[
              { label: labels.stats.total, value: stats.total },
              { label: labels.stats.arrivals, value: stats.arrivals },
              { label: labels.stats.departures, value: stats.departures },
              { label: labels.stats.inHouse, value: stats.inHouse },
              { label: labels.stats.vip, value: stats.vip },
            ].map((item) => (
              <div
                key={item.label}
                className="min-w-20 rounded-xl border bg-slate-50 px-2 py-1.5 sm:px-3 sm:py-2"
              >
                <p className="text-[0.65rem] font-semibold uppercase tracking-wide text-muted-foreground">
                  {item.label}
                </p>
                <p className="text-base font-bold sm:text-xl">{item.value}</p>
              </div>
            ))}
          </div>
          <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
            {filterOrder.map((value) => (
              <Button
                key={value}
                type="button"
                size="sm"
                variant={tab === value && !quick ? "default" : "secondary"}
                onClick={() => {
                  setTab(value);
                  setQuick("");
                }}
              >
                {labels.filters[value]}
              </Button>
            ))}
          </div>
          <details className="rounded-xl border bg-slate-50/60 p-2 md:open">
            <summary className="cursor-pointer select-none text-sm font-semibold md:hidden">
              {labels.filter}
            </summary>
            <div className="mt-2 flex gap-2 overflow-x-auto pb-1 md:mt-0 md:flex-wrap md:overflow-visible">
              {(
                [
                  "today",
                  "tomorrow",
                  "this_week",
                  "in_house",
                  "vip",
                  "repeat",
                  "checked_in",
                  "checked_out",
                  "due_out",
                ] as const
              ).map((value) => (
                <Button
                  key={value}
                  type="button"
                  size="sm"
                  variant={
                    isQuickActive(value, quick, tab, statusFilter)
                      ? "default"
                      : "ghost"
                  }
                  onClick={() => {
                    if (value === "in_house") {
                      setTab("in_house");
                      setQuick("");
                    } else if (value === "checked_out") {
                      setTab("checked_out");
                      setQuick("");
                    } else if (value === "checked_in") {
                      setTab("all");
                      setStatusFilter("checked_in");
                      setQuick("");
                    } else {
                      setTab("all");
                      setQuick(value);
                    }
                  }}
                >
                  {quickLabel(value, labels)}
                </Button>
              ))}
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => {
                  setTab("all");
                  setQuick("");
                  setQ("");
                  setRoomFilter("");
                  setGuestFilter("");
                  setStatusFilter("");
                }}
              >
                {labels.reset}
              </Button>
            </div>
          </details>
        </CardContent>
      </Card>

      <div className="grid gap-3 md:hidden">
        {pageRows.map((reservation) => (
          <MobileCard
            key={reservation.id}
            reservation={reservation}
            labels={labels}
            selected={reservation.id === selectedId}
            onOpen={() => openReservation(reservation.id)}
            onPrefetch={() => prefetchReservation(reservation.id)}
            onMenu={(event) => openMenu(event, reservation)}
          />
        ))}
      </div>

      <Card className="hidden overflow-hidden md:block">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[56rem] text-sm">
            <thead className="sticky top-14 z-10 bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500 shadow-sm">
              <tr>
                {visible.map((column) => {
                  const sortKey = sortableColumns[column.key];
                  const active = sortKey && sort.key === sortKey;
                  return (
                    <th
                      key={column.key}
                      className={`border-b px-3 py-2.5 font-semibold ${sortKey ? "cursor-pointer select-none hover:text-slate-800" : ""}`}
                      onClick={() => applySort(column.key)}
                    >
                      <span className="inline-flex items-center gap-1">{column.header}{sortKey ? <ArrowUpDown className="h-3.5 w-3.5" aria-hidden="true" /> : null}</span>
                      {active ? (
                        <span className="ml-1">
                          {sort.dir === 1 ? "▲" : "▼"}
                        </span>
                      ) : null}
                    </th>
                  );
                })}
              </tr>
              <tr className="bg-white">
                {visible.map((column) => (
                  <th key={column.key} className="border-b px-2 py-1.5">
                    {column.key === "room" ? (
                      <input
                        value={roomFilter}
                        onChange={(event) => setRoomFilter(event.target.value)}
                        aria-label={labels.headers.room}
                        className="h-8 w-full min-w-[4rem] rounded-lg border px-2 text-xs font-normal"
                      />
                    ) : column.key === "guest" ? (
                      <input
                        value={guestFilter}
                        onChange={(event) => setGuestFilter(event.target.value)}
                        aria-label={labels.headers.guest}
                        className="h-8 w-full min-w-[6rem] rounded-lg border px-2 text-xs font-normal"
                      />
                    ) : column.key === "status" ? (
                      <select
                        value={statusFilter}
                        onChange={(event) =>
                          setStatusFilter(
                            event.target.value as ReservationStatus | "",
                          )
                        }
                        aria-label={labels.headers.status}
                        className="h-8 w-full rounded-lg border bg-white px-1 text-xs font-normal"
                      >
                        <option value="">{labels.filters.all}</option>
                        {(
                          Object.keys(labels.status) as ReservationStatus[]
                        ).map((status) => (
                          <option key={status} value={status}>
                            {labels.status[status]}
                          </option>
                        ))}
                      </select>
                    ) : null}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {pageRows.map((reservation) => (
                <Row
                  key={reservation.id}
                  reservation={reservation}
                  columns={visible}
                  labels={labels}
                  selected={reservation.id === selectedId}
                  onOpen={() => openReservation(reservation.id)}
                  onPrefetch={() => prefetchReservation(reservation.id)}
                  onMenu={(event) => openMenu(event, reservation)}
                />
              ))}
            </tbody>
          </table>
        </div>
        {!pageRows.length ? (
          <p className="p-6 text-sm text-muted-foreground">{labels.noMatch}</p>
        ) : null}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t bg-slate-50 px-4 py-3 text-sm">
          <span>
            {rows.length} · {safePage}/{pageCount}
          </span>
          <div className="flex gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={safePage <= 1}
              onClick={() => setPage(safePage - 1)}
            >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />{labels.previous}
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={safePage >= pageCount}
              onClick={() => setPage(safePage + 1)}
            >
              {labels.next}<ChevronRight className="h-4 w-4" aria-hidden="true" />
            </Button>
          </div>
        </div>
      </Card>

      {isPending ? (
        <div className="fixed inset-x-0 top-0 z-[60] h-1 animate-pulse bg-blue-600" />
      ) : null}

      {menu ? (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          title={guestDisplayName(menu.reservation.guests)}
          onClose={() => setMenu(null)}
          closeLabel={labels.menu.closeMenu}
        >
          <ReservationMenuItems
            reservationId={menu.reservation.id}
            status={menu.reservation.status}
            labels={labels.menu}
            onAction={() => setMenu(null)}
          />
        </ContextMenu>
      ) : null}
    </div>
  );
}

function Row({
  reservation,
  columns,
  labels,
  selected,
  onOpen,
  onPrefetch,
  onMenu,
}: {
  reservation: FrontOfficeReservation;
  columns: ColumnDef[];
  labels: ReservationListLabels;
  selected: boolean;
  onOpen: () => void;
  onPrefetch: () => void;
  onMenu: (event: React.MouseEvent) => void;
}) {
  return (
    <tr
      role="link"
      tabIndex={0}
      aria-current={selected ? "true" : undefined}
      onClick={onOpen}
      onMouseEnter={onPrefetch}
      onContextMenu={onMenu}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          onOpen();
        }
      }}
      className={`touch-manipulation select-none cursor-pointer border-b transition hover:bg-blue-50/60 ${selected ? "bg-blue-50" : ""}`}
    >
      {columns.map((column) => (
        <td key={column.key} className="px-3 py-2.5 align-top">
          {renderCell(reservation, column.key, labels)}
        </td>
      ))}
    </tr>
  );
}

function MobileCard({
  reservation,
  labels,
  selected,
  onOpen,
  onPrefetch,
  onMenu,
}: {
  reservation: FrontOfficeReservation;
  labels: ReservationListLabels;
  selected: boolean;
  onOpen: () => void;
  onPrefetch: () => void;
  onMenu: (event: React.MouseEvent) => void;
}) {
  return (
    <article
      role="button"
      tabIndex={0}
      aria-current={selected ? "true" : undefined}
      onClick={onOpen}
      onPointerDown={onPrefetch}
      onContextMenu={onMenu}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          onOpen();
        }
      }}
      className={`touch-callout-none select-none touch-manipulation rounded-2xl border bg-white p-4 shadow-sm ${selected ? "ring-2 ring-blue-500" : ""}`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <p className="flex min-w-0 items-center gap-1.5 truncate text-base font-semibold text-blue-700">
              <User className="h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />
              <span className="truncate">{guestDisplayName(reservation.guests)}</span>
            </p>
            <GuestFlags guest={reservation.guests} />
          </div>
          <p className="text-sm text-muted-foreground">
            {labels.headers.room} {reservation.rooms?.number ?? "—"} ·{" "}
            {dateNights(reservation.check_in, reservation.check_out)}{" "}
            {labels.headers.nights}
          </p>
          {reservation.guests?.email || reservation.guests?.phone ? (
            <p className="flex flex-wrap items-center gap-x-3 gap-y-1 truncate text-xs text-muted-foreground">
              {reservation.guests?.email ? <span className="inline-flex items-center gap-1"><Mail className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />{reservation.guests.email}</span> : null}
              {reservation.guests?.phone ? <span className="inline-flex items-center gap-1"><Phone className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />{reservation.guests.phone}</span> : null}
            </p>
          ) : null}
        </div>
        <StatusPill
          status={reservation.status}
          label={labels.status[reservation.status]}
        />
      </div>
      <div className="mt-3 grid grid-cols-2 gap-2 text-sm">
        <InfoMini label={labels.headers.arrival} value={reservation.check_in} />
        <InfoMini
          label={labels.headers.departure}
          value={reservation.check_out}
        />
        <InfoMini
          label={labels.headers.adults}
          value={String(reservation.adults)}
        />
        <InfoMini
          label={labels.headers.children}
          value={String(reservation.children)}
        />
      </div>
      {reservation.notes ? (
        <p className="mt-2 line-clamp-2 rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-900">
          {reservation.notes}
        </p>
      ) : null}
      <div className="mt-3 flex items-center justify-between gap-2">
        <span>
          {reservation.rooms ? (
            <HousekeepingPill
              status={reservation.rooms.housekeeping_status}
              label={labels.housekeeping[reservation.rooms.housekeeping_status]}
            />
          ) : null}
        </span>
        <ReservationActionsButton
          reservationId={reservation.id}
          status={reservation.status}
          title={guestDisplayName(reservation.guests)}
          labels={labels.menu}
          triggerLabel={labels.headers.actions}
          triggerClassName="inline-flex h-9 items-center justify-center rounded-xl bg-blue-600 px-4 text-sm font-semibold text-white transition hover:bg-blue-700"
        />
      </div>
    </article>
  );
}
function GuestFlags({ guest }: { guest: FrontOfficeReservation["guests"] }) {
  if (!guest) return null;
  const warning = Boolean(guest.blacklist || guest.internal_warning);
  if (!guest.vip && !warning) return null;
  return (
    <>
      {guest.vip ? (
        <span className="rounded-full bg-amber-100 px-1.5 py-0.5 text-[0.6rem] font-bold uppercase tracking-wide text-amber-800">
          VIP
        </span>
      ) : null}
      {warning ? (
        <span
          title={guest.internal_warning || undefined}
          className="rounded-full bg-rose-100 px-1.5 py-0.5 text-[0.6rem] font-bold text-rose-700"
        >
          ⚠
        </span>
      ) : null}
    </>
  );
}

function InfoMini({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl bg-slate-50 px-3 py-2">
      <p className="text-[0.65rem] font-semibold uppercase text-muted-foreground">
        {label}
      </p>
      <p className="font-medium">{value}</p>
    </div>
  );
}

function renderCell(
  reservation: FrontOfficeReservation,
  key: ColumnKey,
  labels: ReservationListLabels,
) {
  switch (key) {
    case "status":
      return (
        <StatusPill
          status={reservation.status}
          label={labels.status[reservation.status]}
        />
      );
    case "arrival":
      return <span className="whitespace-nowrap">{reservation.check_in}</span>;
    case "departure":
      return <span className="whitespace-nowrap">{reservation.check_out}</span>;
    case "room":
      return (
        <span className="inline-flex items-center gap-1 font-semibold">
          <DoorOpen className="h-3.5 w-3.5 text-teal-700" aria-hidden="true" />
          {reservation.rooms?.number ?? "—"}
        </span>
      );
    case "guest":
      return (
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1 font-medium text-blue-700">
              <User className="h-4 w-4 text-slate-500" aria-hidden="true" />
              {guestDisplayName(reservation.guests)}
            </span>
            <GuestFlags guest={reservation.guests} />
          </div>
          <div className="flex items-center gap-1 truncate text-xs text-muted-foreground">
            {reservation.guests?.email ? <Mail className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" /> : reservation.guests?.phone ? <Phone className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" /> : <AlertCircle className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />}
            <span className="truncate">{reservation.guests?.email ?? reservation.guests?.phone ?? `ID ${reservation.id.slice(0, 8)}`}</span>
          </div>
        </div>
      );
    case "nights":
      return dateNights(reservation.check_in, reservation.check_out);
    case "adults":
      return reservation.adults;
    case "children":
      return reservation.children;
    case "housekeeping":
      return reservation.rooms ? (
        <HousekeepingPill
          status={reservation.rooms.housekeeping_status}
          label={labels.housekeeping[reservation.rooms.housekeeping_status]}
        />
      ) : (
        "—"
      );
  }
}

type ColumnDef = { key: ColumnKey; header: string };
function columnDefs(labels: ReservationListLabels): ColumnDef[] {
  return [
    { key: "status", header: labels.headers.status },
    { key: "arrival", header: labels.headers.arrival },
    { key: "departure", header: labels.headers.departure },
    { key: "room", header: labels.headers.room },
    { key: "guest", header: labels.headers.guest },
    { key: "nights", header: labels.headers.nights },
    { key: "adults", header: labels.headers.adults },
    { key: "children", header: labels.headers.children },
    { key: "housekeeping", header: labels.headers.housekeeping },
  ];
}

function compare(
  a: FrontOfficeReservation,
  b: FrontOfficeReservation,
  key: ReservationSort,
) {
  if (key === "departure")
    return (
      a.check_out.localeCompare(b.check_out) ||
      a.check_in.localeCompare(b.check_in)
    );
  if (key === "guest")
    return guestDisplayName(a.guests).localeCompare(guestDisplayName(b.guests));
  if (key === "room")
    return (a.rooms?.number ?? "").localeCompare(
      b.rooms?.number ?? "",
      undefined,
      { numeric: true },
    );
  if (key === "status")
    return (
      a.status.localeCompare(b.status) || a.check_in.localeCompare(b.check_in)
    );
  return (
    a.check_in.localeCompare(b.check_in) ||
    (a.rooms?.number ?? "").localeCompare(b.rooms?.number ?? "", undefined, {
      numeric: true,
    })
  );
}

function applyQuickFilter(
  reservations: FrontOfficeReservation[],
  quick: "" | "today" | "tomorrow" | "this_week" | "vip" | "repeat" | "due_out",
  today: string,
  allReservations: FrontOfficeReservation[],
) {
  if (!quick) return reservations;
  const tomorrow = addDays(today, 1);
  const weekEnd = addDays(today, 7);
  const primaryGuestCounts =
    quick === "repeat"
      ? allReservations.reduce<Record<string, number>>(
          (counts, reservation) => {
            counts[reservation.primary_guest_id] =
              (counts[reservation.primary_guest_id] ?? 0) + 1;
            return counts;
          },
          {},
        )
      : null;
  return reservations.filter((reservation) => {
    if (quick === "today")
      return reservation.check_in <= today && reservation.check_out >= today;
    if (quick === "tomorrow")
      return (
        reservation.check_in <= tomorrow && reservation.check_out >= tomorrow
      );
    if (quick === "this_week")
      return reservation.check_in < weekEnd && reservation.check_out > today;
    if (quick === "vip") return Boolean(reservation.guests?.vip);
    if (quick === "repeat")
      return (primaryGuestCounts?.[reservation.primary_guest_id] ?? 0) > 1;
    if (quick === "due_out")
      return (
        reservation.check_out === today && reservation.status === "checked_in"
      );
    return true;
  });
}

function quickLabel(
  value:
    | "today"
    | "tomorrow"
    | "this_week"
    | "in_house"
    | "vip"
    | "repeat"
    | "checked_in"
    | "checked_out"
    | "due_out",
  labels: ReservationListLabels,
) {
  if (value === "in_house") return labels.filters.in_house;
  if (value === "checked_out") return labels.filters.checked_out;
  if (value === "checked_in") return labels.status.checked_in;
  if (value === "today") return labels.quick.today;
  if (value === "tomorrow") return labels.quick.tomorrow;
  if (value === "this_week") return labels.quick.thisWeek;
  if (value === "vip") return labels.quick.vip;
  if (value === "repeat") return labels.quick.repeat;
  return labels.quick.dueOut;
}

function isQuickActive(
  value:
    | "today"
    | "tomorrow"
    | "this_week"
    | "in_house"
    | "vip"
    | "repeat"
    | "checked_in"
    | "checked_out"
    | "due_out",
  quick: "" | "today" | "tomorrow" | "this_week" | "vip" | "repeat" | "due_out",
  tab: ReservationFilter,
  statusFilter: "" | ReservationStatus,
) {
  if (value === "in_house") return !quick && tab === "in_house";
  if (value === "checked_out") return !quick && tab === "checked_out";
  if (value === "checked_in") return !quick && statusFilter === "checked_in";
  return quick === value;
}
