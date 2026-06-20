"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  assignRoomAuto,
  changeReservationStatus,
  clearRoomAssignment,
  deleteReservation,
  lockFolio,
  unlockFolio,
} from "@/server/actions/reservations";
import { createInvoiceFromReservation } from "@/server/actions/invoices";
import type { Dictionary } from "@/lib/i18n";
import type { ReservationStatus } from "@/types/domain";

type MenuLabels = Dictionary["calendarMenu"];

/**
 * The real reservation quick-actions, shared by the calendar context menu and
 * the reservation-list action sheet. Every item performs a real action: opens
 * the detail page, opens the folio PDF, changes status, creates an invoice, or
 * deletes — no placeholder windows.
 */
export function ReservationMenuItems({
  reservationId,
  status,
  roomId,
  folioLocked = false,
  labels,
  onAction,
}: {
  reservationId: string;
  status: ReservationStatus;
  roomId?: string | null;
  folioLocked?: boolean | null;
  labels: MenuLabels;
  onAction?: () => void;
}) {
  const tab = (id: string) =>
    `/reservations?selected=${reservationId}&tab=${id}`;
  return (
    <>
      <Link href={tab("info")} onClick={onAction}>
        {labels.openDetails}
      </Link>
      <Link
        href={`${tab("info")}#reservation-form-${reservationId}`}
        onClick={onAction}
      >
        {labels.edit}
      </Link>
      <Link
        href={`${tab("info")}#reservation-form-${reservationId}`}
        onClick={onAction}
      >
        {labels.moveRoom}
      </Link>
      <Link href={tab("guest")} onClick={onAction}>
        {labels.addGuest}
      </Link>
      <hr className="my-1 border-slate-100" />
      <Link href={`${tab("folio")}#add-charge`} onClick={onAction}>
        {labels.quickCharge}
      </Link>
      <Link href={`${tab("payments")}#payment-form`} onClick={onAction}>
        {labels.quickPayment}
      </Link>
      <Link href={tab("folio")} onClick={onAction}>
        {labels.openFolio}
      </Link>
      <Link href={tab("pricing")} onClick={onAction}>
        {labels.openPricing}
      </Link>
      <Link href={tab("invoices")} onClick={onAction}>
        {labels.openInvoices}
      </Link>
      <Link href={tab("payments")} onClick={onAction}>
        {labels.openPayments}
      </Link>
      <a
        href={`/reservations/${reservationId}/folio`}
        target="_blank"
        rel="noopener noreferrer"
        onClick={onAction}
      >
        {labels.downloadFolio}
      </a>
      <Link
        href={`/reservations/${reservationId}/registration`}
        onClick={onAction}
      >
        {labels.registrationForm}
      </Link>
      <form action={folioLocked ? unlockFolio : lockFolio}>
        <input type="hidden" name="id" value={reservationId} />
        <input type="hidden" name="return_to" value={`${tab("folio")}`} />
        <button type="submit">{folioLocked ? labels.unlockFolio : labels.lockFolio}</button>
      </form>
      <hr className="my-1 border-slate-100" />
      {(status === "confirmed" || status === "inquiry") && !roomId ? (
        <form action={assignRoomAuto}>
          <input type="hidden" name="id" value={reservationId} />
          <button type="submit">{labels.assignRoom}</button>
        </form>
      ) : null}
      {(status === "confirmed" || status === "inquiry") && roomId ? (
        <form action={clearRoomAssignment}>
          <input type="hidden" name="id" value={reservationId} />
          <button type="submit">{labels.clearRoom}</button>
        </form>
      ) : null}
      <Link href={`/reservations?moveDates=${reservationId}`} onClick={onAction}>
        {labels.moveDates}
      </Link>
      <Link href="/rooms/available" onClick={onAction}>
        {labels.availableRooms}
      </Link>
      <Link href="/rooms/type-availability" onClick={onAction}>
        {labels.typeAvailability}
      </Link>
      <Link href="/reservations/groups" onClick={onAction}>
        {labels.groupReservations}
      </Link>
      <hr className="my-1 border-slate-100" />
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
        <StatusForm id={reservationId} status="no_show" label={labels.noShow} />
      ) : null}
      <form action={createInvoiceFromReservation}>
        <input type="hidden" name="reservation_id" value={reservationId} />
        <button type="submit">{labels.createOpenInvoice}</button>
      </form>
      <hr className="my-1 border-slate-100" />
      <form action={deleteReservation}>
        <input type="hidden" name="id" value={reservationId} />
        <button
          type="submit"
          className="text-rose-600"
          onClick={(event) => {
            if (!window.confirm(labels.delete)) event.preventDefault();
          }}
        >
          {labels.delete}
        </button>
      </form>
    </>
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

const SHEET_ITEMS =
  "grid gap-1 [&_a]:block [&_a]:rounded-xl [&_a]:px-4 [&_a]:py-3 [&_a:active]:bg-muted [&_button]:w-full [&_button]:rounded-xl [&_button]:px-4 [&_button]:py-3 [&_button]:text-left [&_button:active]:bg-muted";
const DROPDOWN_ITEMS =
  "grid gap-0.5 text-sm [&_a]:block [&_a]:rounded-lg [&_a]:px-3 [&_a]:py-2 [&_a:hover]:bg-muted [&_button]:w-full [&_button]:rounded-lg [&_button]:px-3 [&_button]:py-2 [&_button]:text-left [&_button:hover]:bg-muted";

/**
 * A button that opens the reservation quick-actions as a bottom sheet on mobile
 * and an anchored dropdown on larger screens.
 */
export function ReservationActionsButton({
  reservationId,
  status,
  roomId,
  folioLocked,
  title,
  labels,
  triggerLabel,
  triggerClassName,
}: {
  reservationId: string;
  status: ReservationStatus;
  roomId?: string | null;
  folioLocked?: boolean | null;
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
              <strong className="min-w-0 truncate">
                {title ?? labels.actionsTitle}
              </strong>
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
              <ReservationMenuItems
                reservationId={reservationId}
                status={status}
                roomId={roomId}
                folioLocked={folioLocked}
                labels={labels}
                onAction={close}
              />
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
            className={`absolute right-0 z-50 mt-1 min-w-52 rounded-xl border bg-white p-2 shadow-xl ${DROPDOWN_ITEMS}`}
            onClick={(event) => event.stopPropagation()}
          >
            <ReservationMenuItems
              reservationId={reservationId}
              status={status}
              roomId={roomId}
              folioLocked={folioLocked}
              labels={labels}
              onAction={close}
            />
          </div>
        </>
      ) : null}
    </div>
  );
}
