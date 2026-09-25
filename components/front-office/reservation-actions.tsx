"use client";

// Reservation quick actions — a thin wrapper around the SHARED reservation
// command registry (lib/front-office/reservation-commands). The calendar bar
// menu, the room rack, the reservation list sheet and the detail header all
// render this component, so there is exactly ONE definition of which actions
// exist, when they are allowed and what they execute.

import { useEffect, useMemo, useState } from "react";
import {
  ReservationCommandList,
  useReservationCommandRuntime,
} from "@/components/front-office/reservation-command-menu";
import { useRouter } from "next/navigation";
import type { Dictionary } from "@/lib/i18n";
import type { ReservationStatus } from "@/types/domain";
import { useCurrentRole } from "@/components/auth/current-role";
import {
  toReservationCommandSnapshot,
  type ReservationCommandContext,
  type ReservationCommandSurface,
} from "@/lib/front-office/reservation-commands";

type MenuLabels = Dictionary["calendarMenu"];

export function ReservationMenuItems({
  reservationId,
  status,
  roomId,
  folioLocked = false,
  guestName,
  email,
  phone,
  checkIn,
  checkOut,
  hotelId = "",
  currentUserRole = "",
  pristineDeletable = null,
  surface = "reception-calendar",
  today,
  onAction,
}: {
  reservationId: string;
  status: ReservationStatus;
  roomId?: string | null;
  folioLocked?: boolean | null;
  guestName?: string;
  email?: string | null;
  phone?: string | null;
  checkIn?: string;
  checkOut?: string;
  hotelId?: string;
  /** The authenticated hotel-member role. An empty/unknown role fails closed —
   *  every sensitive command hides and the server re-checks anyway. */
  currentUserRole?: string;
  /** Server-confirmed erroneous-record deletion eligibility (detail surface). */
  pristineDeletable?: boolean | null;
  surface?: ReservationCommandSurface;
  /** The hotel's current day (YYYY-MM-DD, hotel timezone). Gates check-in,
   *  no-show and reopen commands; falls back to the device's local day. */
  today?: string;
  /** Kept for call-site compatibility; labels now come from the registry. */
  labels?: MenuLabels;
  onAction?: () => void;
}) {
  const router = useRouter();
  const runtime = useReservationCommandRuntime({ onMutated: () => router.refresh() });
  // Explicit prop wins; otherwise fall back to the app-shell role context. An
  // empty result fails closed (sensitive commands hide; server re-checks).
  const contextRole = useCurrentRole();
  const effectiveRole = currentUserRole || contextRole;
  const ctx = useMemo<ReservationCommandContext>(
    () => ({
      hotelId,
      reservationIds: [reservationId],
      reservations: [
        toReservationCommandSnapshot({
          id: reservationId,
          status,
          checkIn,
          checkOut,
          roomId,
          guestName,
          email,
          phone,
          folioLocked,
          pristineDeletable,
        }),
      ],
      surface,
      currentUserRole: effectiveRole,
      // Not the UTC day: between midnight and 01:00/02:00 in Austria the UTC
      // date is still "yesterday", which hid check-in for today's arrivals.
      today: today || localDay(),
    }),
    [hotelId, reservationId, status, checkIn, checkOut, roomId, guestName, email, phone, folioLocked, pristineDeletable, surface, effectiveRole, today],
  );
  return <ReservationCommandList ctx={ctx} runtime={runtime} onAction={onAction} />;
}

const SHEET_ITEMS =
  "grid gap-1 [&_a]:block [&_a]:rounded-xl [&_a]:px-4 [&_a]:py-3 [&_a:active]:bg-muted";

/**
 * A button that opens the reservation quick-actions as a bottom sheet on mobile
 * and an anchored dropdown on larger screens.
 */
/** YYYY-MM-DD of the device's local calendar day. */
function localDay(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

export function ReservationActionsButton({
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
  currentUserRole = "",
  pristineDeletable = null,
  title,
  labels,
  triggerLabel,
  triggerClassName,
}: {
  reservationId: string;
  status: ReservationStatus;
  roomId?: string | null;
  /** Stay dates: without them reinstate / undo check-out were never offered. */
  checkIn?: string;
  checkOut?: string;
  today?: string;
  folioLocked?: boolean | null;
  guestName?: string;
  email?: string | null;
  phone?: string | null;
  currentUserRole?: string;
  pristineDeletable?: boolean | null;
  title?: string;
  labels: MenuLabels;
  triggerLabel: string;
  triggerClassName?: string;
}) {
  const [open, setOpen] = useState(false);
  const [mobile, setMobile] = useState(false);

  useEffect(() => {
    if (!open) return;
    setMobile(window.innerWidth < 768);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  useEffect(() => {
    if (!open || !mobile) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, [open, mobile]);

  const close = () => setOpen(false);

  const items = (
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
      currentUserRole={currentUserRole}
      pristineDeletable={pristineDeletable}
      surface="reservation-detail"
      labels={labels}
      onAction={close}
    />
  );

  return (
    <div className="relative inline-block">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        className={
          triggerClassName ??
          "inline-flex h-9 items-center justify-center rounded-xl border bg-card px-3 text-sm font-medium transition hover:bg-muted"
        }
        onClick={(event) => {
          event.stopPropagation();
          setOpen((value) => !value);
        }}
      >
        {triggerLabel}
      </button>

      {open && mobile ? (
        <>
          <button
            aria-label={labels.closeMenu}
            type="button"
            className="fixed inset-0 z-40 touch-none bg-slate-950/40"
            onClick={(event) => {
              event.stopPropagation();
              close();
            }}
          />
          <div
            role="menu"
            className="fixed inset-x-0 bottom-0 z-50 overflow-hidden rounded-t-3xl border bg-white text-base shadow-2xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="mx-auto mt-2 h-1.5 w-12 rounded-full bg-slate-300" />
            <div className="flex items-center justify-between gap-3 border-b px-4 py-3">
              <strong className="min-w-0 truncate">{title ?? labels.actionsTitle}</strong>
              <button
                type="button"
                aria-label={labels.closeMenu}
                className="shrink-0 rounded-xl border px-4 py-2 text-sm font-medium"
                onClick={close}
              >
                ✕
              </button>
            </div>
            <div
              className={`max-h-[70dvh] overflow-y-auto overscroll-contain p-3 pb-[max(1rem,env(safe-area-inset-bottom))] ${SHEET_ITEMS}`}
            >
              {items}
            </div>
          </div>
        </>
      ) : null}

      {open && !mobile ? (
        <>
          <button
            aria-label={labels.closeMenu}
            type="button"
            className="fixed inset-0 z-40 cursor-default"
            onClick={(event) => {
              event.stopPropagation();
              close();
            }}
          />
          <div
            role="menu"
            className="absolute right-0 z-50 mt-1 min-w-60 rounded-xl border bg-white p-2 shadow-xl"
            onClick={(event) => event.stopPropagation()}
          >
            {items}
          </div>
        </>
      ) : null}
    </div>
  );
}
