"use client";

import { useState } from "react";
import Link from "next/link";
import { addDays } from "@/lib/calendar/date-range";
import { changeReservationStatus, deleteReservation } from "@/server/actions/reservations";
import { updateRoomHousekeepingStatusAction } from "@/server/actions/rooms";
import { cn } from "@/lib/utils";
import type { ReservationStatus } from "@/types/domain";

type MenuState = { x: number; y: number; kind: "cell" | "reservation" | "room"; index?: number } | null;

export function CalendarCellLayer({ roomId, hotelId, dates, today, visibleStart, daysInView }: { roomId: string; hotelId: string; dates: string[]; today: string; visibleStart: string; daysInView: number }) {
  const [dragStart, setDragStart] = useState<number | null>(null);
  const [dragEnd, setDragEnd] = useState<number | null>(null);
  const [menu, setMenu] = useState<MenuState>(null);
  const selectionActive = dragStart !== null && dragEnd !== null;
  function openCreate(startIndex: number, endIndex: number) {
    const first = Math.min(startIndex, endIndex);
    const last = Math.max(startIndex, endIndex);
    const params = new URLSearchParams({ start: visibleStart, view: String(daysInView), createRoomId: roomId, createDate: dates[first], createCheckOut: addDays(dates[last], 1) });
    window.location.href = `/calendar?${params.toString()}`;
  }
  return <div className="contents" onMouseLeave={() => { if (dragStart !== null) setDragEnd(dragStart); }}>{dates.map((date, index) => {
    const selected = selectionActive && index >= Math.min(dragStart, dragEnd) && index <= Math.max(dragStart, dragEnd);
    return <button key={`${roomId}-${date}`} type="button" title={`Create reservation on ${date}`} className={cn("border-r bg-white/60 transition hover:bg-blue-50", date === today && "bg-blue-50/70", selected && "bg-blue-200/70 ring-1 ring-inset ring-blue-500")} onMouseDown={(event) => { if (event.button !== 0) return; setDragStart(index); setDragEnd(index); }} onMouseEnter={() => { if (dragStart !== null) setDragEnd(index); }} onMouseUp={() => { if (dragStart !== null) openCreate(dragStart, index); setDragStart(null); setDragEnd(null); }} onContextMenu={(event) => { event.preventDefault(); setMenu({ x: event.clientX, y: event.clientY, kind: "cell", index }); }} />;
  })}{menu?.kind === "cell" ? <ContextMenu x={menu.x} y={menu.y} onClose={() => setMenu(null)}><Link href={`/calendar?start=${visibleStart}&view=${daysInView}&createRoomId=${roomId}&createDate=${dates[menu.index ?? 0]}&createCheckOut=${addDays(dates[menu.index ?? 0], 1)}`}>New reservation</Link><Link href="/rooms">Open room</Link><form action={updateRoomHousekeepingStatusAction}><input type="hidden" name="id" value={roomId} /><input type="hidden" name="hotel_id" value={hotelId} /><input type="hidden" name="housekeeping_status" value="out_of_order" /><button type="submit">Mark out of order</button></form><Link href="/room-rack">Open room rack</Link></ContextMenu> : null}</div>;
}

export function ReservationBarMenu({ reservationId, status, children }: { reservationId: string; status: ReservationStatus; children: React.ReactNode }) {
  const [menu, setMenu] = useState<MenuState>(null);
  return <span className="contents" onContextMenu={(event) => { event.preventDefault(); setMenu({ x: event.clientX, y: event.clientY, kind: "reservation" }); }}>{children}{menu ? <ContextMenu x={menu.x} y={menu.y} onClose={() => setMenu(null)}><Link href={`?reservationId=${reservationId}`}>Open details</Link><Link href={`/reservations?selected=${reservationId}`}>Edit</Link>{status === "confirmed" ? <StatusForm id={reservationId} status="checked_in" label="Check in" /> : null}{status === "checked_in" ? <StatusForm id={reservationId} status="checked_out" label="Check out" /> : null}{status === "confirmed" || status === "inquiry" ? <StatusForm id={reservationId} status="cancelled" label="Cancel" /> : null}{status === "confirmed" ? <StatusForm id={reservationId} status="no_show" label="No show" /> : null}<form action={deleteReservation}><input type="hidden" name="id" value={reservationId} /><button type="submit">Delete</button></form></ContextMenu> : null}</span>;
}

export function RoomCellMenu({ roomId, hotelId, children }: { roomId: string; hotelId: string; children: React.ReactNode }) {
  const [menu, setMenu] = useState<MenuState>(null);
  return <span className="contents" onContextMenu={(event) => { event.preventDefault(); setMenu({ x: event.clientX, y: event.clientY, kind: "room" }); }}>{children}{menu ? <ContextMenu x={menu.x} y={menu.y} onClose={() => setMenu(null)}><RoomStatusForm id={roomId} hotelId={hotelId} status="clean" label="Set clean" /><RoomStatusForm id={roomId} hotelId={hotelId} status="dirty" label="Set dirty" /><RoomStatusForm id={roomId} hotelId={hotelId} status="inspected" label="Set inspected" /><RoomStatusForm id={roomId} hotelId={hotelId} status="out_of_order" label="Set out of order" /><Link href="/rooms">Open room</Link><Link href={`/calendar?createRoomId=${roomId}`}>New reservation</Link></ContextMenu> : null}</span>;
}

function StatusForm({ id, status, label }: { id: string; status: ReservationStatus; label: string }) {
  return <form action={changeReservationStatus}><input type="hidden" name="id" value={id} /><input type="hidden" name="status" value={status} /><button type="submit">{label}</button></form>;
}

function RoomStatusForm({ id, hotelId, status, label }: { id: string; hotelId: string; status: string; label: string }) {
  return <form action={updateRoomHousekeepingStatusAction}><input type="hidden" name="id" value={id} /><input type="hidden" name="hotel_id" value={hotelId} /><input type="hidden" name="housekeeping_status" value={status} /><button type="submit">{label}</button></form>;
}

function ContextMenu({ x, y, onClose, children }: { x: number; y: number; onClose: () => void; children: React.ReactNode }) {
  return <><button aria-label="Close context menu" className="fixed inset-0 z-40 cursor-default" type="button" onClick={onClose} /><div className="fixed z-50 grid min-w-44 gap-1 rounded-xl border bg-white p-2 text-left text-sm shadow-xl [&_a]:rounded-lg [&_a]:px-3 [&_a]:py-2 [&_a:hover]:bg-muted [&_button]:w-full [&_button]:rounded-lg [&_button]:px-3 [&_button]:py-2 [&_button]:text-left [&_button:hover]:bg-muted" style={{ left: x, top: y }}>{children}</div></>;
}

export function RoomRackCardMenu({ roomId, hotelId, createDate, children }: { roomId: string; hotelId: string; createDate: string; children: React.ReactNode }) {
  const [menu, setMenu] = useState<MenuState>(null);
  return <span className="contents" onContextMenu={(event) => { event.preventDefault(); setMenu({ x: event.clientX, y: event.clientY, kind: "room" }); }}>{children}{menu ? <ContextMenu x={menu.x} y={menu.y} onClose={() => setMenu(null)}><RoomStatusForm id={roomId} hotelId={hotelId} status="clean" label="Set clean" /><RoomStatusForm id={roomId} hotelId={hotelId} status="dirty" label="Set dirty" /><RoomStatusForm id={roomId} hotelId={hotelId} status="inspected" label="Set inspected" /><RoomStatusForm id={roomId} hotelId={hotelId} status="out_of_order" label="Set out of order" /><Link href="/rooms">Open room</Link><Link href={`/calendar?createRoomId=${roomId}&createDate=${createDate}`}>New reservation</Link></ContextMenu> : null}</span>;
}
