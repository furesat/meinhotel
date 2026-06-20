import Link from "next/link";
import { addDays } from "@/lib/calendar/date-range";
import {
  addReservationGuest,
  changeReservationStatus,
  createReservation,
  deleteReservation,
  removeReservationGuest,
  updateReservation,
} from "@/server/actions/reservations";
import { Button } from "@/components/ui/button";
import { ConfirmSubmit } from "@/components/ui/confirm-submit";
import { Card, CardContent } from "@/components/ui/card";
import { RowLink } from "@/components/ui/row-link";
import { ReservationForm } from "@/components/front-office/reservation-form";
import {
  HousekeepingBadge,
  StatusBadge,
  formatGuestName,
  nights,
} from "@/components/front-office-utils";
import type {
  FrontOfficeGuest,
  FrontOfficeReservation,
  ReservationFilter,
  ReservationSort,
} from "@/lib/front-office/metrics";
import type { Dictionary } from "@/lib/i18n";
import type { ReservationStatus } from "@/types/domain";

const transitions: Record<ReservationStatus, ReservationStatus[]> = {
  inquiry: ["confirmed", "cancelled"],
  confirmed: ["checked_in", "cancelled", "no_show"],
  checked_in: ["checked_out"],
  checked_out: [],
  cancelled: [],
  no_show: [],
};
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

function selectedHref(
  id: string,
  filter: ReservationFilter,
  sort: ReservationSort,
  q: string,
) {
  const params = new URLSearchParams({ selected: id });
  if (filter !== "all") params.set("filter", filter);
  if (sort !== "arrival") params.set("sort", sort);
  if (q) params.set("q", q);
  return `/reservations?${params.toString()}`;
}

function listHref(filter: ReservationFilter, sort: ReservationSort, q: string) {
  const params = new URLSearchParams();
  if (filter !== "all") params.set("filter", filter);
  if (sort !== "arrival") params.set("sort", sort);
  if (q) params.set("q", q);
  const query = params.toString();
  return query ? `/reservations?${query}` : "/reservations";
}

export function ReservationCenter({
  reservations,
  rooms,
  guests,
  filter,
  sort,
  q,
  page,
  pageCount,
  total,
  selected,
  create,
  t,
}: {
  reservations: FrontOfficeReservation[];
  rooms: { id: string; number: string; housekeeping_status: string }[];
  guests: FrontOfficeGuest[];
  filter: ReservationFilter;
  sort: ReservationSort;
  q: string;
  page: number;
  pageCount: number;
  total: number;
  selected?: FrontOfficeReservation;
  create?: boolean;
  t: Dictionary;
}) {
  const drawerOpen = Boolean(selected || create);
  const closeHref = listHref(filter, sort, q);
  return (
    <div className="relative">
      <div className="min-w-0 space-y-4">
        <ReservationFilters filter={filter} sort={sort} q={q} t={t} />
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[72rem] text-sm">
              <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  {[
                    t.reservations.headers.status,
                    t.reservations.headers.arrival,
                    t.reservations.headers.departure,
                    t.reservations.headers.room,
                    t.reservations.headers.guest,
                    t.reservations.headers.nights,
                    t.reservations.headers.adults,
                    t.reservations.headers.children,
                    t.reservations.headers.housekeeping,
                  ].map((heading, index) => (
                    <th
                      key={index}
                      className="border-b px-3 py-2 font-semibold"
                    >
                      {heading}
                    </th>
                  ))}
                </tr>
                <tr className="bg-white normal-case tracking-normal text-slate-400">
                  <th className="px-3 py-1">
                    <span className="sr-only">
                      {t.reservations.headers.status}
                    </span>
                  </th>
                  <th className="px-3 py-1">
                    <input
                      form="reservation-filter-form"
                      name="arrival"
                      placeholder={t.reservations.headers.arrival}
                      className="h-7 w-full rounded-md border px-2 text-xs"
                    />
                  </th>
                  <th className="px-3 py-1">
                    <input
                      form="reservation-filter-form"
                      name="departure"
                      placeholder={t.reservations.headers.departure}
                      className="h-7 w-full rounded-md border px-2 text-xs"
                    />
                  </th>
                  <th className="px-3 py-1">
                    <input
                      form="reservation-filter-form"
                      name="room"
                      placeholder={t.reservations.headers.room}
                      className="h-7 w-full rounded-md border px-2 text-xs"
                    />
                  </th>
                  <th className="px-3 py-1">
                    <input
                      form="reservation-filter-form"
                      name="q"
                      defaultValue={q}
                      placeholder={t.reservations.headers.guest}
                      className="h-7 w-full rounded-md border px-2 text-xs"
                    />
                  </th>
                  <th
                    colSpan={4}
                    className="px-3 py-1 text-right text-[0.65rem]"
                  >
                    {t.reservations.clickRowHint}
                  </th>
                </tr>
              </thead>
              <tbody>
                {reservations.map((reservation) => (
                  <ReservationRow
                    key={reservation.id}
                    reservation={reservation}
                    href={selectedHref(reservation.id, filter, sort, q)}
                    selected={selected?.id === reservation.id}
                  />
                ))}
              </tbody>
            </table>
          </div>
          {!reservations.length ? (
            <p className="p-6 text-sm text-muted-foreground">
              {t.reservations.noMatch}
            </p>
          ) : null}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t bg-slate-50 px-4 py-3 text-sm">
            <span>
              {t.reservations.count(total)} ·{" "}
              {t.reservations.pageOf(page, pageCount)}
            </span>
            <div className="flex gap-2">
              <Button asChild variant="secondary" size="sm">
                <Link
                  href={pageHref({
                    page: Math.max(1, page - 1),
                    filter,
                    sort,
                    q,
                  })}
                >
                  {t.common.previous}
                </Link>
              </Button>
              <Button asChild variant="secondary" size="sm">
                <Link
                  href={pageHref({
                    page: Math.min(pageCount, page + 1),
                    filter,
                    sort,
                    q,
                  })}
                >
                  {t.common.next}
                </Link>
              </Button>
            </div>
          </div>
        </Card>
      </div>
      {drawerOpen ? (
        selected ? (
          <ReservationDetail
            reservation={selected}
            rooms={rooms}
            guests={guests}
            closeHref={closeHref}
            t={t}
          />
        ) : (
          <CreateDrawer
            rooms={rooms}
            guests={guests}
            closeHref={closeHref}
            t={t}
          />
        )
      ) : null}
    </div>
  );
}

function ReservationFilters({
  filter,
  sort,
  q,
  t,
}: {
  filter: ReservationFilter;
  sort: ReservationSort;
  q: string;
  t: Dictionary;
}) {
  return (
    <Card>
      <CardContent className="space-y-3 pt-6">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <form
            id="reservation-filter-form"
            className="grid flex-1 gap-2 sm:grid-cols-[1fr_auto_auto]"
          >
            <input type="hidden" name="filter" value={filter} />
            <input
              name="q"
              defaultValue={q}
              placeholder={t.reservations.searchPlaceholder}
              aria-label={t.common.search}
              className="h-10 rounded-xl border px-3 text-sm"
            />
            <select
              name="sort"
              defaultValue={sort}
              aria-label={t.reservations.headers.status}
              className="h-10 rounded-xl border bg-white px-3 text-sm"
            >
              <option value="arrival">{t.reservations.sort.arrival}</option>
              <option value="departure">{t.reservations.sort.departure}</option>
              <option value="guest">{t.reservations.sort.guest}</option>
              <option value="room">{t.reservations.sort.room}</option>
              <option value="status">{t.reservations.sort.status}</option>
            </select>
            <Button type="submit">{t.common.search}</Button>
          </form>
          <Button
            asChild
            href={`/reservations?selected=new`}
            size="sm"
            variant="ghost"
            className="h-8 px-2 text-xs"
          >
            + {t.reservations.newReservation}
          </Button>
        </div>
        <div className="flex flex-wrap gap-2">
          {filterOrder.map((value) => (
            <Button
              key={value}
              asChild
              variant={filter === value ? "default" : "secondary"}
              size="sm"
            >
              <Link href={filterHref(value, sort, q)}>
                {t.reservations.filters[value]}
              </Link>
            </Button>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}

function ReservationRow({
  reservation,
  href,
  selected,
}: {
  reservation: FrontOfficeReservation;
  href: string;
  selected: boolean;
}) {
  return (
    <RowLink
      href={href}
      selected={selected}
      className={`cursor-pointer border-b transition hover:bg-blue-50/60 ${selected ? "bg-blue-50" : ""}`}
    >
      <td className="px-3 py-3">
        <StatusBadge status={reservation.status} />
      </td>
      <td className="px-3 py-3 whitespace-nowrap">{reservation.check_in}</td>
      <td className="px-3 py-3 whitespace-nowrap">{reservation.check_out}</td>
      <td className="px-3 py-3 font-semibold">
        {reservation.rooms?.number ?? "—"}
      </td>
      <td className="px-3 py-3">
        <span className="font-medium text-blue-700">
          {formatGuestName(reservation.guests)}
        </span>
        <div className="text-xs text-muted-foreground">
          {reservation.guests?.email ??
            reservation.guests?.phone ??
            `ID ${reservation.id.slice(0, 8)}`}
        </div>
      </td>
      <td className="px-3 py-3">
        {nights(reservation.check_in, reservation.check_out)}
      </td>
      <td className="px-3 py-3">{reservation.adults}</td>
      <td className="px-3 py-3">{reservation.children}</td>
      <td className="px-3 py-3">
        {reservation.rooms ? (
          <HousekeepingBadge status={reservation.rooms.housekeeping_status} />
        ) : (
          "—"
        )}
      </td>
    </RowLink>
  );
}

function ReservationDetail({
  reservation,
  rooms,
  guests,
  closeHref,
  t,
}: {
  reservation: FrontOfficeReservation;
  rooms: { id: string; number: string; housekeeping_status: string }[];
  guests: FrontOfficeGuest[];
  closeHref: string;
  t: Dictionary;
}) {
  return (
    <aside className="fixed inset-y-0 right-0 z-30 w-full max-w-[28rem] overflow-y-auto border-l bg-white p-5 shadow-2xl sm:top-14">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            {t.reservations.workspace}
          </p>
          <h2 className="text-xl font-bold">
            {formatGuestName(reservation.guests)}
          </h2>
          <p className="text-sm text-muted-foreground">
            {t.reservationForm.room} {reservation.rooms?.number ?? "—"} ·{" "}
            {reservation.check_in} → {reservation.check_out}
          </p>
        </div>
        <Button asChild variant="ghost" size="sm" href={closeHref}>
          {t.common.close}
        </Button>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <StatusBadge status={reservation.status} />
        <StatusActions reservation={reservation} t={t} />
      </div>
      <QuickReservationActions reservation={reservation} rooms={rooms} />
      <ReservationForm
        compact
        id={`reservation-form-${reservation.id}`}
        rooms={rooms}
        guests={guests}
        reservation={reservation}
        submitLabel={t.reservations.save}
        t={t}
      />
      <AdditionalGuests reservation={reservation} guests={guests} t={t} />
      <div className="flex items-center justify-between rounded-xl border bg-slate-50 p-3 text-xs text-muted-foreground">
        <span>{t.reservations.detailsBody(reservation.id.slice(0, 8))}</span>
        <form action={deleteReservation}>
          <input type="hidden" name="id" value={reservation.id} />
          <ConfirmSubmit
            size="sm"
            variant="ghost"
            message={t.reservations.deleteConfirm}
          >
            {t.common.delete}
          </ConfirmSubmit>
        </form>
      </div>
    </aside>
  );
}

function QuickReservationActions({
  reservation,
  rooms,
}: {
  reservation: FrontOfficeReservation;
  rooms: { id: string; number: string; housekeeping_status: string }[];
}) {
  const previousDeparture = addDays(reservation.check_out, -1);
  const nextDeparture = addDays(reservation.check_out, 1);
  const canShorten = previousDeparture > reservation.check_in;
  return (
    <div className="rounded-xl border bg-slate-50 p-3">
      <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        Quick actions
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        <ReservationUpdateButton
          reservation={reservation}
          checkOut={nextDeparture}
          label="Extend 1 night"
        />
        <ReservationUpdateButton
          reservation={reservation}
          checkOut={previousDeparture}
          label="Shorten 1 night"
          disabled={!canShorten}
        />
        <form action={createReservation} className="sm:col-span-2">
          <input type="hidden" name="room_id" value={reservation.room_id} />
          <input
            type="hidden"
            name="primary_guest_id"
            value={reservation.primary_guest_id}
          />
          <input
            type="hidden"
            name="check_in"
            value={addDays(reservation.check_out, 1)}
          />
          <input
            type="hidden"
            name="check_out"
            value={addDays(reservation.check_out, 2)}
          />
          <input type="hidden" name="adults" value={reservation.adults} />
          <input type="hidden" name="children" value={reservation.children} />
          <input type="hidden" name="status" value="confirmed" />
          <input type="hidden" name="notes" value={reservation.notes ?? ""} />
          <Button
            type="submit"
            size="sm"
            variant="secondary"
            className="w-full"
          >
            Duplicate to next stay
          </Button>
        </form>
        <form action={updateReservation} className="flex gap-2 sm:col-span-2">
          <ReservationHiddenFields reservation={reservation} />
          <select
            name="room_id"
            defaultValue={reservation.room_id}
            aria-label="Move room"
            className="h-9 min-w-0 flex-1 rounded-lg border bg-white px-2 text-sm"
          >
            {rooms.map((room) => (
              <option key={room.id} value={room.id}>
                {room.number}
                {room.housekeeping_status === "out_of_order" ? " (OOO)" : ""}
              </option>
            ))}
          </select>
          <Button type="submit" size="sm" variant="secondary">
            Move room
          </Button>
        </form>
      </div>
    </div>
  );
}

function ReservationUpdateButton({
  reservation,
  checkOut,
  label,
  disabled = false,
}: {
  reservation: FrontOfficeReservation;
  checkOut: string;
  label: string;
  disabled?: boolean;
}) {
  return (
    <form action={updateReservation}>
      <ReservationHiddenFields reservation={reservation} checkOut={checkOut} />
      <Button
        type="submit"
        size="sm"
        variant="secondary"
        className="w-full"
        disabled={disabled}
      >
        {label}
      </Button>
    </form>
  );
}

function ReservationHiddenFields({
  reservation,
  checkOut = reservation.check_out,
}: {
  reservation: FrontOfficeReservation;
  checkOut?: string;
}) {
  return (
    <>
      <input type="hidden" name="id" value={reservation.id} />
      <input type="hidden" name="room_id" value={reservation.room_id} />
      <input
        type="hidden"
        name="primary_guest_id"
        value={reservation.primary_guest_id}
      />
      <input type="hidden" name="check_in" value={reservation.check_in} />
      <input type="hidden" name="check_out" value={checkOut} />
      <input type="hidden" name="adults" value={reservation.adults} />
      <input type="hidden" name="children" value={reservation.children} />
      <input type="hidden" name="notes" value={reservation.notes ?? ""} />
    </>
  );
}

function CreateDrawer({
  rooms,
  guests,
  closeHref,
  t,
}: {
  rooms: { id: string; number: string; housekeeping_status: string }[];
  guests: FrontOfficeGuest[];
  closeHref: string;
  t: Dictionary;
}) {
  return (
    <aside className="fixed inset-y-0 right-0 z-30 w-full max-w-[28rem] overflow-y-auto border-l bg-white p-5 shadow-2xl sm:top-14">
      <div className="flex items-start justify-between gap-3">
        <h2 className="text-xl font-bold">{t.reservations.newReservation}</h2>
        <Button asChild variant="ghost" size="sm" href={closeHref}>
          {t.common.close}
        </Button>
      </div>
      <ReservationForm
        compact
        rooms={rooms}
        guests={guests}
        submitLabel={t.reservations.create}
        t={t}
      />
    </aside>
  );
}

function StatusActions({
  reservation,
  t,
}: {
  reservation: FrontOfficeReservation;
  t: Dictionary;
}) {
  const allowed = transitions[reservation.status];
  if (!allowed.length)
    return (
      <span className="rounded-xl bg-muted px-3 py-1.5 text-xs text-muted-foreground">
        {t.reservations.final}
      </span>
    );
  return (
    <>
      {allowed.map((status) => (
        <form key={status} action={changeReservationStatus}>
          <input type="hidden" name="id" value={reservation.id} />
          <input type="hidden" name="status" value={status} />
          <Button
            type="submit"
            size="sm"
            variant={
              status === "cancelled" || status === "no_show"
                ? "secondary"
                : "default"
            }
          >
            {t.reservations.actions[status]}
          </Button>
        </form>
      ))}
    </>
  );
}

function AdditionalGuests({
  reservation,
  guests,
  t,
}: {
  reservation: FrontOfficeReservation;
  guests: FrontOfficeGuest[];
  t: Dictionary;
}) {
  const assigned = new Set([
    reservation.primary_guest_id,
    ...(reservation.reservation_guests ?? []).map((guest) => guest.guest_id),
  ]);
  return (
    <div className="rounded-xl border p-3">
      <h3 className="font-semibold">{t.additionalGuests.title}</h3>
      <div className="mt-2 flex flex-wrap gap-2">
        {reservation.reservation_guests?.length ? (
          reservation.reservation_guests.map((entry) => (
            <form
              key={entry.guest_id}
              action={removeReservationGuest}
              className="flex items-center gap-2 rounded-full bg-muted px-3 py-1 text-sm"
            >
              <input
                type="hidden"
                name="reservation_id"
                value={reservation.id}
              />
              <input type="hidden" name="guest_id" value={entry.guest_id} />
              <span>{formatGuestName(entry.guests)}</span>
              <button
                className="font-semibold"
                type="submit"
                aria-label={t.additionalGuests.remove(
                  formatGuestName(entry.guests),
                )}
              >
                ×
              </button>
            </form>
          ))
        ) : (
          <p className="text-sm text-muted-foreground">
            {t.additionalGuests.none}
          </p>
        )}
      </div>
      <form action={addReservationGuest} className="mt-3 flex flex-col gap-2">
        <input type="hidden" name="reservation_id" value={reservation.id} />
        <select
          name="guest_id"
          required
          aria-label={t.additionalGuests.add}
          className="h-10 rounded-xl border bg-white px-3 text-sm"
        >
          <option value="">{t.additionalGuests.addPlaceholder}</option>
          {guests
            .filter((guest) => !assigned.has(guest.id))
            .map((guest) => (
              <option key={guest.id} value={guest.id}>
                {formatGuestName(guest)}
              </option>
            ))}
        </select>
        <Button type="submit" variant="secondary">
          {t.additionalGuests.add}
        </Button>
      </form>
    </div>
  );
}

function filterHref(
  filter: ReservationFilter,
  sort: ReservationSort,
  q: string,
) {
  const params = new URLSearchParams({ filter, sort, page: "1" });
  if (q) params.set("q", q);
  return `/reservations?${params.toString()}`;
}

function pageHref({
  page,
  filter,
  sort,
  q,
}: {
  page: number;
  filter: ReservationFilter;
  sort: ReservationSort;
  q: string;
}) {
  const params = new URLSearchParams({ page: String(page), filter, sort });
  if (q) params.set("q", q);
  return `/reservations?${params.toString()}`;
}
