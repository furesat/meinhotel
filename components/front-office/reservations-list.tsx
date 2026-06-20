"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { HousekeepingPill, StatusPill } from "@/components/front-office/badges";
import { filterReservations, guestDisplayName, searchReservations, type FrontOfficeReservation, type ReservationFilter, type ReservationSort } from "@/lib/front-office/metrics";
import type { HousekeepingStatus, ReservationStatus } from "@/types/domain";

export type ReservationListLabels = {
  status: Record<ReservationStatus, string>;
  housekeeping: Record<HousekeepingStatus, string>;
  headers: { status: string; arrival: string; departure: string; room: string; guest: string; nights: string; adults: string; children: string; housekeeping: string };
  sort: { arrival: string; departure: string; guest: string; room: string; status: string };
  filters: Record<ReservationFilter, string>;
  search: string;
  searchPlaceholder: string;
  newReservation: string;
  noMatch: string;
  columns: string;
  reset: string;
  previous: string;
  next: string;
};

type ColumnKey = "status" | "arrival" | "departure" | "room" | "guest" | "nights" | "adults" | "children" | "housekeeping";
const PAGE_SIZE = 20;
const filterOrder: ReservationFilter[] = ["all", "arrivals", "departures", "in_house", "future", "checked_out", "cancelled", "no_show"];
const sortableColumns: Record<ColumnKey, ReservationSort | null> = { status: "status", arrival: "arrival", departure: "departure", room: "room", guest: "guest", nights: null, adults: null, children: null, housekeeping: null };
const HIDDEN_COLS_KEY = "meinhotel_res_cols";

export function ReservationsList({ reservations, today, selectedId, labels }: { reservations: FrontOfficeReservation[]; today: string; selectedId?: string; labels: ReservationListLabels }) {
  const router = useRouter();
  const [tab, setTab] = useState<ReservationFilter>("all");
  const [q, setQ] = useState("");
  const [roomFilter, setRoomFilter] = useState("");
  const [guestFilter, setGuestFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState<"" | ReservationStatus>("");
  const [sort, setSort] = useState<{ key: ReservationSort; dir: 1 | -1 }>({ key: "arrival", dir: 1 });
  const [page, setPage] = useState(1);
  const [hidden, setHidden] = useState<Set<ColumnKey>>(new Set());
  const [showCols, setShowCols] = useState(false);

  useEffect(() => {
    const stored = window.localStorage.getItem(HIDDEN_COLS_KEY);
    if (stored) setHidden(new Set(JSON.parse(stored) as ColumnKey[]));
  }, []);
  useEffect(() => { setPage(1); }, [tab, q, roomFilter, guestFilter, statusFilter]);

  function toggleColumn(key: ColumnKey) {
    setHidden((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key); else next.add(key);
      window.localStorage.setItem(HIDDEN_COLS_KEY, JSON.stringify([...next]));
      return next;
    });
  }

  function applySort(key: ColumnKey) {
    const sortKey = sortableColumns[key];
    if (!sortKey) return;
    setSort((prev) => (prev.key === sortKey ? { key: sortKey, dir: prev.dir === 1 ? -1 : 1 } : { key: sortKey, dir: 1 }));
  }

  const rows = useMemo(() => {
    let list = filterReservations(reservations, tab, today);
    list = searchReservations(list, q);
    if (roomFilter.trim()) list = list.filter((r) => (r.rooms?.number ?? "").toLowerCase().includes(roomFilter.trim().toLowerCase()));
    if (guestFilter.trim()) list = list.filter((r) => guestDisplayName(r.guests).toLowerCase().includes(guestFilter.trim().toLowerCase()));
    if (statusFilter) list = list.filter((r) => r.status === statusFilter);
    return [...list].sort((a, b) => compare(a, b, sort.key) * sort.dir);
  }, [reservations, tab, q, roomFilter, guestFilter, statusFilter, sort, today]);

  const pageCount = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const safePage = Math.min(page, pageCount);
  const pageRows = rows.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);
  const columns = columnDefs(labels);
  const visible = columns.filter((column) => !hidden.has(column.key));

  return <div className="space-y-3">
    <Card><CardContent className="space-y-3 pt-6">
      <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-1 items-center gap-2"><input value={q} onChange={(event) => setQ(event.target.value)} placeholder={labels.searchPlaceholder} aria-label={labels.search} className="h-10 w-full max-w-md rounded-xl border px-3 text-sm" /></div>
        <div className="flex items-center gap-2">
          <div className="relative"><Button type="button" size="sm" variant="secondary" onClick={() => setShowCols((value) => !value)}>{labels.columns} ▾</Button>{showCols ? <><button aria-label="close" className="fixed inset-0 z-40 cursor-default" onClick={() => setShowCols(false)} /><div className="absolute right-0 z-50 mt-1 grid w-52 gap-1 rounded-xl border bg-white p-2 text-sm shadow-xl">{columns.map((column) => <label key={column.key} className="flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-muted"><input type="checkbox" checked={!hidden.has(column.key)} onChange={() => toggleColumn(column.key)} />{column.header}</label>)}</div></> : null}</div>
          <Button type="button" size="sm" onClick={() => router.push("/reservations?selected=new")}>+ {labels.newReservation}</Button>
        </div>
      </div>
      <div className="flex flex-wrap gap-2">{filterOrder.map((value) => <Button key={value} type="button" size="sm" variant={tab === value ? "default" : "secondary"} onClick={() => setTab(value)}>{labels.filters[value]}</Button>)}</div>
    </CardContent></Card>

    <Card className="overflow-hidden"><div className="overflow-x-auto"><table className="w-full text-sm">
      <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
        <tr>{visible.map((column) => { const sortKey = sortableColumns[column.key]; const active = sortKey && sort.key === sortKey; return <th key={column.key} className={`border-b px-3 py-2.5 font-semibold ${sortKey ? "cursor-pointer select-none hover:text-slate-800" : ""}`} onClick={() => applySort(column.key)}>{column.header}{active ? <span className="ml-1">{sort.dir === 1 ? "▲" : "▼"}</span> : null}</th>; })}</tr>
        <tr className="bg-white">{visible.map((column) => <th key={column.key} className="border-b px-2 py-1.5">{column.key === "room" ? <input value={roomFilter} onChange={(event) => setRoomFilter(event.target.value)} aria-label={labels.headers.room} className="h-8 w-full min-w-[4rem] rounded-lg border px-2 text-xs font-normal" /> : column.key === "guest" ? <input value={guestFilter} onChange={(event) => setGuestFilter(event.target.value)} aria-label={labels.headers.guest} className="h-8 w-full min-w-[6rem] rounded-lg border px-2 text-xs font-normal" /> : column.key === "status" ? <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value as ReservationStatus | "")} aria-label={labels.headers.status} className="h-8 w-full rounded-lg border bg-white px-1 text-xs font-normal"><option value="">{labels.filters.all}</option>{(Object.keys(labels.status) as ReservationStatus[]).map((status) => <option key={status} value={status}>{labels.status[status]}</option>)}</select> : null}</th>)}</tr>
      </thead>
      <tbody>{pageRows.map((reservation) => <Row key={reservation.id} reservation={reservation} columns={visible} labels={labels} selected={reservation.id === selectedId} onOpen={() => router.push(`/reservations?selected=${reservation.id}`)} />)}</tbody>
    </table></div>{!pageRows.length ? <p className="p-6 text-sm text-muted-foreground">{labels.noMatch}</p> : null}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t bg-slate-50 px-4 py-3 text-sm"><span>{rows.length} · {safePage}/{pageCount}</span><div className="flex gap-2"><Button type="button" variant="secondary" size="sm" disabled={safePage <= 1} onClick={() => setPage(safePage - 1)}>{labels.previous}</Button><Button type="button" variant="secondary" size="sm" disabled={safePage >= pageCount} onClick={() => setPage(safePage + 1)}>{labels.next}</Button></div></div>
    </Card>
  </div>;
}

function Row({ reservation, columns, labels, selected, onOpen }: { reservation: FrontOfficeReservation; columns: ColumnDef[]; labels: ReservationListLabels; selected: boolean; onOpen: () => void }) {
  return <tr role="link" tabIndex={0} aria-current={selected ? "true" : undefined} onClick={onOpen} onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); onOpen(); } }} className={`cursor-pointer border-b transition hover:bg-blue-50/60 ${selected ? "bg-blue-50" : ""}`}>
    {columns.map((column) => <td key={column.key} className="px-3 py-2.5 align-top">{renderCell(reservation, column.key, labels)}</td>)}
  </tr>;
}

function renderCell(reservation: FrontOfficeReservation, key: ColumnKey, labels: ReservationListLabels) {
  switch (key) {
    case "status": return <StatusPill status={reservation.status} label={labels.status[reservation.status]} />;
    case "arrival": return <span className="whitespace-nowrap">{reservation.check_in}</span>;
    case "departure": return <span className="whitespace-nowrap">{reservation.check_out}</span>;
    case "room": return <span className="font-semibold">{reservation.rooms?.number ?? "—"}</span>;
    case "guest": return <div><span className="font-medium text-blue-700">{guestDisplayName(reservation.guests)}</span><div className="text-xs text-muted-foreground">{reservation.guests?.email ?? reservation.guests?.phone ?? `ID ${reservation.id.slice(0, 8)}`}</div></div>;
    case "nights": return Math.max(0, Math.round((Date.parse(`${reservation.check_out}T00:00:00Z`) - Date.parse(`${reservation.check_in}T00:00:00Z`)) / 86_400_000));
    case "adults": return reservation.adults;
    case "children": return reservation.children;
    case "housekeeping": return reservation.rooms ? <HousekeepingPill status={reservation.rooms.housekeeping_status} label={labels.housekeeping[reservation.rooms.housekeeping_status]} /> : "—";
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

function compare(a: FrontOfficeReservation, b: FrontOfficeReservation, key: ReservationSort) {
  if (key === "departure") return a.check_out.localeCompare(b.check_out) || a.check_in.localeCompare(b.check_in);
  if (key === "guest") return guestDisplayName(a.guests).localeCompare(guestDisplayName(b.guests));
  if (key === "room") return (a.rooms?.number ?? "").localeCompare(b.rooms?.number ?? "", undefined, { numeric: true });
  if (key === "status") return a.status.localeCompare(b.status) || a.check_in.localeCompare(b.check_in);
  return a.check_in.localeCompare(b.check_in) || (a.rooms?.number ?? "").localeCompare(b.rooms?.number ?? "", undefined, { numeric: true });
}
