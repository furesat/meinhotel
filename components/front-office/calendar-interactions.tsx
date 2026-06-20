"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { addDays } from "@/lib/calendar/date-range";
import {
  changeReservationStatus,
  deleteReservation,
} from "@/server/actions/reservations";
import { updateRoomHousekeepingStatusAction } from "@/server/actions/rooms";
import { cn } from "@/lib/utils";
import { openPmsWorkspace } from "@/components/pms-workspace-manager";
import type { Dictionary } from "@/lib/i18n";
import type { ReservationStatus } from "@/types/domain";

type MenuLabels = Dictionary["calendarMenu"];
type MenuState = {
  x: number;
  y: number;
  kind: "cell" | "reservation" | "room";
  index?: number;
  source?: "touch" | "mouse";
} | null;

export function CalendarCellLayer({
  roomId,
  hotelId,
  dates,
  today,
  visibleStart,
  daysInView,
  labels,
}: {
  roomId: string;
  hotelId: string;
  dates: string[];
  today: string;
  visibleStart: string;
  daysInView: number;
  labels: MenuLabels;
}) {
  const [dragStart, setDragStart] = useState<number | null>(null);
  const [dragEnd, setDragEnd] = useState<number | null>(null);
  const [menu, setMenu] = useState<MenuState>(null);
  const selectionActive = dragStart !== null && dragEnd !== null;
  function openCreate(startIndex: number, endIndex: number) {
    const first = Math.min(startIndex, endIndex);
    const last = Math.max(startIndex, endIndex);
    const params = new URLSearchParams({
      start: visibleStart,
      view: String(daysInView),
      createRoomId: roomId,
      createDate: dates[first],
      createCheckOut: addDays(dates[last], 1),
    });
    window.history.replaceState(null, "", `/calendar?${params.toString()}`);
    openPmsWorkspace("reservation", {
      title: labels.newReservation,
      room: roomId,
      draft: {
        check_in: dates[first],
        check_out: addDays(dates[last], 1),
        room_id: roomId,
      },
    });
  }
  return (
    <div
      className="contents"
      onMouseLeave={() => {
        if (dragStart !== null) setDragEnd(dragStart);
      }}
    >
      {dates.map((date, index) => {
        const selected =
          selectionActive &&
          index >= Math.min(dragStart, dragEnd) &&
          index <= Math.max(dragStart, dragEnd);
        return (
          <button
            key={`${roomId}-${date}`}
            type="button"
            title={labels.newReservation}
            className={cn(
              "h-full border-r border-slate-100 bg-white/40 transition hover:bg-blue-50",
              isWeekend(date) && "bg-slate-50/60",
              date === today && "bg-blue-50/60",
              selected && "bg-blue-200/70 ring-1 ring-inset ring-blue-500",
            )}
            onMouseDown={(event) => {
              if (event.button !== 0) return;
              setDragStart(index);
              setDragEnd(index);
            }}
            onMouseEnter={() => {
              if (dragStart !== null) setDragEnd(index);
            }}
            onMouseUp={() => {
              if (dragStart !== null) openCreate(dragStart, index);
              setDragStart(null);
              setDragEnd(null);
            }}
            onContextMenu={(event) => {
              event.preventDefault();
              setMenu({
                x: event.clientX,
                y: event.clientY,
                kind: "cell",
                index,
                source: "mouse",
              });
            }}
            onTouchStart={(event) => {
              const touch = event.touches[0];
              window.setTimeout(
                () =>
                  setMenu({
                    x: touch.clientX,
                    y: touch.clientY,
                    kind: "cell",
                    index,
                    source: "touch",
                  }),
                520,
              );
            }}
          />
        );
      })}
      {menu?.kind === "cell" ? (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          onClose={() => setMenu(null)}
          closeLabel={labels.closeMenu}
        >
          <Link
            href={`/calendar?start=${visibleStart}&view=${daysInView}&createRoomId=${roomId}&createDate=${dates[menu.index ?? 0]}&createCheckOut=${addDays(dates[menu.index ?? 0], 1)}`}
          >
            {labels.newReservation}
          </Link>
          <Link href="/rooms">{labels.openRoom}</Link>
          <form action={updateRoomHousekeepingStatusAction}>
            <input type="hidden" name="id" value={roomId} />
            <input type="hidden" name="hotel_id" value={hotelId} />
            <input
              type="hidden"
              name="housekeeping_status"
              value="out_of_order"
            />
            <button type="submit">{labels.markOutOfOrder}</button>
          </form>
          <Link href="/room-rack">{labels.openRoomRack}</Link>
        </ContextMenu>
      ) : null}
    </div>
  );
}

export function ReservationBarMenu({
  reservationId,
  status,
  children,
  labels,
}: {
  reservationId: string;
  status: ReservationStatus;
  children: React.ReactNode;
  labels: MenuLabels;
  visibleStart: string;
  daysInView: number;
}) {
  const [menu, setMenu] = useState<MenuState>(null);
  return (
    <span
      className="contents select-none"
      onContextMenu={(event) => {
        event.preventDefault();
        setMenu({
          x: event.clientX,
          y: event.clientY,
          kind: "reservation",
          source: "mouse",
        });
      }}
      onTouchStart={(event) => {
        const touch = event.touches[0];
        window.setTimeout(
          () =>
            setMenu({
              x: touch.clientX,
              y: touch.clientY,
              kind: "reservation",
              source: "touch",
            }),
          520,
        );
      }}
    >
      {children}
      {menu ? (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          onClose={() => setMenu(null)}
          closeLabel={labels.closeMenu}
        >
          <button
            type="button"
            onClick={() =>
              openPmsWorkspace("reservation", {
                id: reservationId,
                title: `Reservation ${reservationId.slice(0, 8)}`,
                status,
              })
            }
          >
            {labels.openDetails}
          </button>
          <button
            type="button"
            onClick={() =>
              openPmsWorkspace("reservation", {
                id: reservationId,
                title: `Reservation ${reservationId.slice(0, 8)}`,
                status,
              })
            }
          >
            {labels.edit}
          </button>
          <button
            type="button"
            onClick={() =>
              openPmsWorkspace("folio", {
                id: reservationId,
                title: `Folio ${reservationId.slice(0, 8)}`,
              })
            }
          >
            {labels.openFolio}
          </button>
          <button
            type="button"
            onClick={() =>
              openPmsWorkspace("invoice", {
                id: reservationId,
                title: `Invoice ${reservationId.slice(0, 8)}`,
              })
            }
          >
            {labels.createOpenInvoice}
          </button>
          {status === "confirmed" ? (
            <StatusForm
              id={reservationId}
              status="checked_in"
              label={labels.checkIn}
            />
          ) : null}
          {status === "checked_in" ? (
            <StatusForm
              id={reservationId}
              status="checked_out"
              label={labels.checkOut}
            />
          ) : null}
          {status === "confirmed" || status === "inquiry" ? (
            <StatusForm
              id={reservationId}
              status="cancelled"
              label={labels.cancel}
            />
          ) : null}
          {status === "confirmed" ? (
            <StatusForm
              id={reservationId}
              status="no_show"
              label={labels.noShow}
            />
          ) : null}
          <form action={deleteReservation}>
            <input type="hidden" name="id" value={reservationId} />
            <button type="submit">{labels.delete}</button>
          </form>
        </ContextMenu>
      ) : null}
    </span>
  );
}

export function RoomCellMenu({
  roomId,
  hotelId,
  children,
  labels,
}: {
  roomId: string;
  hotelId: string;
  children: React.ReactNode;
  labels: MenuLabels;
}) {
  const [menu, setMenu] = useState<MenuState>(null);
  return (
    <span
      className="contents select-none"
      onContextMenu={(event) => {
        event.preventDefault();
        setMenu({
          x: event.clientX,
          y: event.clientY,
          kind: "room",
          source: "mouse",
        });
      }}
    >
      {children}
      {menu ? (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          onClose={() => setMenu(null)}
          closeLabel={labels.closeMenu}
        >
          <RoomStatusForm
            id={roomId}
            hotelId={hotelId}
            status="clean"
            label={labels.setClean}
          />
          <RoomStatusForm
            id={roomId}
            hotelId={hotelId}
            status="dirty"
            label={labels.setDirty}
          />
          <RoomStatusForm
            id={roomId}
            hotelId={hotelId}
            status="inspected"
            label={labels.setInspected}
          />
          <RoomStatusForm
            id={roomId}
            hotelId={hotelId}
            status="out_of_order"
            label={labels.setOutOfOrder}
          />
          <Link href="/rooms">{labels.openRoom}</Link>
          <Link href={`/calendar?createRoomId=${roomId}`}>
            {labels.newReservation}
          </Link>
        </ContextMenu>
      ) : null}
    </span>
  );
}

export function RoomRackCardMenu({
  roomId,
  hotelId,
  createDate,
  children,
  labels,
}: {
  roomId: string;
  hotelId: string;
  createDate: string;
  children: React.ReactNode;
  labels: MenuLabels;
}) {
  const [menu, setMenu] = useState<MenuState>(null);
  return (
    <span
      className="contents select-none"
      onContextMenu={(event) => {
        event.preventDefault();
        setMenu({
          x: event.clientX,
          y: event.clientY,
          kind: "room",
          source: "mouse",
        });
      }}
    >
      {children}
      {menu ? (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          onClose={() => setMenu(null)}
          closeLabel={labels.closeMenu}
        >
          <RoomStatusForm
            id={roomId}
            hotelId={hotelId}
            status="clean"
            label={labels.setClean}
          />
          <RoomStatusForm
            id={roomId}
            hotelId={hotelId}
            status="dirty"
            label={labels.setDirty}
          />
          <RoomStatusForm
            id={roomId}
            hotelId={hotelId}
            status="inspected"
            label={labels.setInspected}
          />
          <RoomStatusForm
            id={roomId}
            hotelId={hotelId}
            status="out_of_order"
            label={labels.setOutOfOrder}
          />
          <Link href="/rooms">{labels.openRoom}</Link>
          <Link
            href={`/calendar?createRoomId=${roomId}&createDate=${createDate}`}
          >
            {labels.newReservation}
          </Link>
        </ContextMenu>
      ) : null}
    </span>
  );
}

function StatusForm({
  id,
  status,
  label,
}: {
  id: string;
  status: ReservationStatus;
  label: string;
}) {
  return (
    <form action={changeReservationStatus}>
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="status" value={status} />
      <button type="submit">{label}</button>
    </form>
  );
}

function RoomStatusForm({
  id,
  hotelId,
  status,
  label,
}: {
  id: string;
  hotelId: string;
  status: string;
  label: string;
}) {
  return (
    <form action={updateRoomHousekeepingStatusAction}>
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="hotel_id" value={hotelId} />
      <input type="hidden" name="housekeeping_status" value={status} />
      <button type="submit">{label}</button>
    </form>
  );
}

function ContextMenu({
  x,
  y,
  onClose,
  closeLabel,
  children,
}: {
  x: number;
  y: number;
  onClose: () => void;
  closeLabel: string;
  children: React.ReactNode;
}) {
  const mobile = typeof window !== "undefined" && window.innerWidth < 768;
  useEffect(() => {
    if (!mobile) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [mobile]);
  if (mobile)
    return (
      <>
        <button
          aria-label={closeLabel}
          className="fixed inset-0 z-40 touch-none bg-slate-950/40"
          type="button"
          onClick={onClose}
        />
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-x-0 bottom-0 z-50 overflow-hidden rounded-t-3xl border bg-white text-left text-base shadow-xl"
        >
          <div className="mx-auto mt-2 h-1.5 w-12 rounded-full bg-slate-300" />
          <div className="flex items-center justify-between border-b px-4 py-3">
            <strong>{closeLabel}</strong>
            <button
              type="button"
              className="rounded-xl px-4 py-2"
              onClick={onClose}
            >
              {closeLabel}
            </button>
          </div>
          <div className="grid max-h-[calc(80dvh-4rem)] gap-1 overflow-y-auto overscroll-contain p-3 pb-[max(1rem,env(safe-area-inset-bottom))] [&_a]:rounded-xl [&_a]:px-4 [&_a]:py-3 [&_button]:w-full [&_button]:rounded-xl [&_button]:px-4 [&_button]:py-3 [&_button]:text-left">
            {children}
          </div>
        </div>
      </>
    );
  const left = Math.max(8, Math.min(x, window.innerWidth - 260));
  const top = Math.max(8, Math.min(y, window.innerHeight - 380));
  return (
    <>
      <button
        aria-label={closeLabel}
        className="fixed inset-0 z-40 cursor-default"
        type="button"
        onClick={onClose}
      />
      <div
        className="fixed z-50 grid min-w-44 gap-1 rounded-xl border bg-white p-2 text-left text-sm shadow-xl [&_a]:rounded-lg [&_a]:px-3 [&_a]:py-2 [&_a:hover]:bg-muted [&_button]:w-full [&_button]:rounded-lg [&_button]:px-3 [&_button]:py-2 [&_button]:text-left [&_button:hover]:bg-muted"
        style={{ left, top }}
      >
        {children}
      </div>
    </>
  );
}

function isWeekend(date: string) {
  const day = new Date(`${date}T00:00:00.000Z`).getUTCDay();
  return day === 0 || day === 6;
}
