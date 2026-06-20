"use client";

import { useCallback, useEffect, useRef, useState } from "react";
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

const LONG_PRESS_MS = 500;
const MOVE_TOLERANCE = 12;

// Long-press helper for touch input. A press only fires after the finger has
// been held still for LONG_PRESS_MS; any meaningful movement (i.e. scrolling)
// cancels it. The click that a browser synthesises after the press is
// suppressed via onClickCapture so a long-press never also triggers the tap
// action (navigation / create) — that is what previously produced two menus.
function useLongPress(onLongPress: (x: number, y: number) => void) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const origin = useRef<{ x: number; y: number } | null>(null);
  const fired = useRef(false);

  const clear = useCallback(() => {
    if (timer.current) {
      clearTimeout(timer.current);
      timer.current = null;
    }
  }, []);

  useEffect(() => clear, [clear]);

  return {
    fired,
    handlers: {
      onPointerDown: (event: React.PointerEvent) => {
        if (event.pointerType === "mouse") return;
        origin.current = { x: event.clientX, y: event.clientY };
        fired.current = false;
        clear();
        timer.current = setTimeout(() => {
          if (!origin.current) return;
          fired.current = true;
          onLongPress(origin.current.x, origin.current.y);
        }, LONG_PRESS_MS);
      },
      onPointerMove: (event: React.PointerEvent) => {
        if (!origin.current) return;
        if (
          Math.abs(event.clientX - origin.current.x) > MOVE_TOLERANCE ||
          Math.abs(event.clientY - origin.current.y) > MOVE_TOLERANCE
        )
          clear();
      },
      onPointerUp: clear,
      onPointerCancel: clear,
      onClickCapture: (event: React.MouseEvent) => {
        if (fired.current) {
          event.preventDefault();
          event.stopPropagation();
          fired.current = false;
        }
      },
      onContextMenuCapture: (event: React.MouseEvent) => {
        // The OS context menu / callout after a long press would otherwise
        // fight with our own sheet on some mobile browsers.
        if (fired.current) event.preventDefault();
      },
    },
  };
}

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

  // Touch long-press bookkeeping (cells are rendered in a map, so we keep the
  // state on the layer rather than per cell).
  const pressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const press = useRef<{
    index: number;
    x: number;
    y: number;
    fired: boolean;
  } | null>(null);
  const clearPress = useCallback(() => {
    if (pressTimer.current) {
      clearTimeout(pressTimer.current);
      pressTimer.current = null;
    }
  }, []);

  // Release a mouse drag even if the pointer is lifted outside the grid.
  useEffect(() => {
    if (dragStart === null) return;
    const reset = () => {
      setDragStart(null);
      setDragEnd(null);
    };
    window.addEventListener("pointerup", reset);
    return () => window.removeEventListener("pointerup", reset);
  }, [dragStart]);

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
    <div className="contents">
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
            onPointerDown={(event) => {
              if (event.pointerType === "mouse") {
                if (event.button !== 0) return;
                setDragStart(index);
                setDragEnd(index);
                return;
              }
              press.current = {
                index,
                x: event.clientX,
                y: event.clientY,
                fired: false,
              };
              clearPress();
              pressTimer.current = setTimeout(() => {
                if (!press.current) return;
                press.current.fired = true;
                setMenu({
                  x: press.current.x,
                  y: press.current.y,
                  kind: "cell",
                  index: press.current.index,
                  source: "touch",
                });
              }, LONG_PRESS_MS);
            }}
            onPointerEnter={() => {
              if (dragStart !== null) setDragEnd(index);
            }}
            onPointerMove={(event) => {
              if (event.pointerType === "mouse" || !press.current) return;
              if (
                Math.abs(event.clientX - press.current.x) > MOVE_TOLERANCE ||
                Math.abs(event.clientY - press.current.y) > MOVE_TOLERANCE
              )
                clearPress();
            }}
            onPointerUp={(event) => {
              if (event.pointerType === "mouse") {
                if (dragStart !== null) openCreate(dragStart, index);
                setDragStart(null);
                setDragEnd(null);
                return;
              }
              clearPress();
              const info = press.current;
              press.current = null;
              if (!info || info.fired) return;
              const moved =
                Math.abs(event.clientX - info.x) > MOVE_TOLERANCE ||
                Math.abs(event.clientY - info.y) > MOVE_TOLERANCE;
              if (!moved) openCreate(info.index, info.index);
            }}
            onPointerCancel={() => {
              clearPress();
              press.current = null;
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
          />
        );
      })}
      {menu?.kind === "cell" ? (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          title={labels.actionsTitle}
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
  statusLabel,
  guestName,
  room,
  arrival,
  departure,
  children,
  labels,
}: {
  reservationId: string;
  status: ReservationStatus;
  statusLabel?: string;
  guestName?: string;
  room?: string;
  arrival?: string;
  departure?: string;
  children: React.ReactNode;
  labels: MenuLabels;
  visibleStart: string;
  daysInView: number;
}) {
  const [menu, setMenu] = useState<MenuState>(null);
  const { handlers } = useLongPress((x, y) =>
    setMenu({ x, y, kind: "reservation", source: "touch" }),
  );
  const payload = {
    id: reservationId,
    title: guestName ?? `Reservation ${reservationId.slice(0, 8)}`,
    guestName,
    status,
    statusLabel,
    room,
    arrival,
    departure,
  };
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
      {...handlers}
    >
      {children}
      {menu ? (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          title={guestName ?? labels.actionsTitle}
          onClose={() => setMenu(null)}
          closeLabel={labels.closeMenu}
        >
          <button
            type="button"
            onClick={() => openPmsWorkspace("reservation", payload)}
          >
            {labels.openDetails}
          </button>
          <button
            type="button"
            onClick={() => openPmsWorkspace("reservation", payload)}
          >
            {labels.edit}
          </button>
          <button
            type="button"
            onClick={() =>
              openPmsWorkspace("folio", {
                ...payload,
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
                ...payload,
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
  const { handlers } = useLongPress((x, y) =>
    setMenu({ x, y, kind: "room", source: "touch" }),
  );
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
      {...handlers}
    >
      {children}
      {menu ? (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          title={labels.actionsTitle}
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
  const { handlers } = useLongPress((x, y) =>
    setMenu({ x, y, kind: "room", source: "touch" }),
  );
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
      {...handlers}
    >
      {children}
      {menu ? (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          title={labels.actionsTitle}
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
  title,
  onClose,
  closeLabel,
  children,
}: {
  x: number;
  y: number;
  title?: string;
  onClose: () => void;
  closeLabel: string;
  children: React.ReactNode;
}) {
  const [mobile, setMobile] = useState(false);
  useEffect(() => {
    setMobile(window.innerWidth < 768);
  }, []);
  useEffect(() => {
    if (!mobile) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [mobile]);
  // Close on Escape for keyboard / desktop users.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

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
          <div className="flex items-center justify-between gap-3 border-b px-4 py-3">
            <strong className="min-w-0 truncate">{title ?? closeLabel}</strong>
            <button
              type="button"
              aria-label={closeLabel}
              className="shrink-0 rounded-xl border px-4 py-2 text-sm font-medium"
              onClick={onClose}
            >
              ✕
            </button>
          </div>
          <div className="grid max-h-[calc(80dvh-4rem)] gap-1 overflow-y-auto overscroll-contain p-3 pb-[max(1rem,env(safe-area-inset-bottom))] [&_a]:rounded-xl [&_a]:px-4 [&_a]:py-3 [&_a:active]:bg-muted [&_button]:w-full [&_button]:rounded-xl [&_button]:px-4 [&_button]:py-3 [&_button]:text-left [&_button:active]:bg-muted">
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
        className="fixed z-50 grid min-w-48 gap-1 rounded-xl border bg-white p-2 text-left text-sm shadow-xl [&_a]:rounded-lg [&_a]:px-3 [&_a]:py-2 [&_a:hover]:bg-muted [&_button]:w-full [&_button]:rounded-lg [&_button]:px-3 [&_button]:py-2 [&_button]:text-left [&_button:hover]:bg-muted"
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
