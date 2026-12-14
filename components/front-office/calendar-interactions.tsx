"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { updateRoomHousekeepingStatusAction } from "@/server/actions/rooms";
import { ReservationMenuItems } from "@/components/front-office/reservation-actions";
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

export function ReservationBarMenu({
  reservationId,
  status,
  roomId,
  checkIn,
  checkOut,
  today,
  folioLocked,
  guestName,
  email,
  phone,
  children,
  labels,
}: {
  reservationId: string;
  status: ReservationStatus;
  /** REAL reservation room id — command eligibility (e.g. Check-in) depends on
   *  it; the display room number is never a substitute. */
  roomId?: string | null;
  checkIn?: string;
  checkOut?: string;
  /** Hotel day (hotel timezone) for check-in / reopen gating. */
  today?: string;
  folioLocked?: boolean | null;
  guestName?: string;
  email?: string | null;
  phone?: string | null;
  children: React.ReactNode;
  labels: MenuLabels;
  visibleStart?: string;
  daysInView?: number;
}) {
  const [menu, setMenu] = useState<MenuState>(null);
  const { handlers } = useLongPress((x, y) =>
    setMenu({ x, y, kind: "reservation", source: "touch" }),
  );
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
          <ReservationMenuItems
            reservationId={reservationId}
            status={status}
            roomId={roomId}
            checkIn={checkIn}
            checkOut={checkOut}
            today={today}
            folioLocked={folioLocked}
            guestName={guestName}
            email={email}
            phone={phone}
            labels={labels}
            onAction={() => setMenu(null)}
          />
        </ContextMenu>
      ) : null}
    </span>
  );
}

export function RoomRackCardMenu({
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
          <Link href="/reception">{labels.newReservation}</Link>
        </ContextMenu>
      ) : null}
    </span>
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

export function ContextMenu({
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
          className="fixed inset-x-0 bottom-0 z-50 overflow-hidden rounded-t-3xl border bg-card text-card-foreground text-left text-base shadow-xl"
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
        className="fixed z-50 grid min-w-48 gap-1 rounded-xl border bg-card text-card-foreground p-2 text-left text-sm shadow-xl [&_a]:rounded-lg [&_a]:px-3 [&_a]:py-2 [&_a:hover]:bg-muted [&_button]:w-full [&_button]:rounded-lg [&_button]:px-3 [&_button]:py-2 [&_button]:text-left [&_button:hover]:bg-muted"
        style={{ left, top }}
      >
        {children}
      </div>
    </>
  );
}
