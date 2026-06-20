import { getCurrentHotel, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getTranslations } from "@/lib/i18n";
import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  ReservationsList,
  type ReservationListLabels,
} from "@/components/front-office/reservations-list";
import { CreateDrawer } from "@/components/front-office/reservation-detail";
import { formatGuestName } from "@/components/front-office-utils";
import { Button } from "@/components/ui/button";
import {
  hotelToday,
  type FrontOfficeGuest,
  type FrontOfficeReservation,
} from "@/lib/front-office/metrics";

type Params = {
  error?: string;
  selected?: string;
  guest?: string;
  filter?: string;
};

export default async function ReservationsPage({
  searchParams,
}: {
  searchParams: Promise<Params>;
}) {
  const user = await requireUser();
  const hotel = await getCurrentHotel(user.id);
  const params = await searchParams;
  const t = await getTranslations();
  if (!hotel)
    return (
      <Card>
        <CardHeader>
          <CardTitle>{t.noHotel.needHotelTitle}</CardTitle>
          <CardDescription>{t.noHotel.needHotelBody}</CardDescription>
        </CardHeader>
      </Card>
    );

  const supabase = await createClient();
  const [roomsResult, guestsResult, reservationsResult] = await Promise.all([
    supabase
      .from("rooms")
      .select("id, number, housekeeping_status")
      .eq("hotel_id", hotel.id)
      .order("number"),
    supabase
      .from("guests")
      .select(
        "id, first_name, last_name, email, phone, date_of_birth, nationality, vip, blacklist, internal_warning, document_number, company_name, notes",
      )
      .eq("hotel_id", hotel.id)
      .order("last_name"),
    supabase
      .from("reservations")
      .select(
        "id, room_id, primary_guest_id, status, check_in, check_out, adults, children, notes, rooms(id, number, housekeeping_status), guests(id, first_name, last_name, email, phone, date_of_birth, nationality, vip, blacklist, internal_warning, document_number, company_name, notes), reservation_guests(guest_id, guests(id, first_name, last_name, email, phone, date_of_birth, nationality, vip, blacklist, internal_warning, document_number, company_name, notes))",
      )
      .eq("hotel_id", hotel.id)
      .order("check_in", { ascending: false })
      .limit(2000),
  ]);
  const queryError =
    roomsResult.error ?? guestsResult.error ?? reservationsResult.error;
  const rooms = roomsResult.data ?? [];
  const guests = (guestsResult.data ?? []) as FrontOfficeGuest[];
  const reservations = (reservationsResult.data ??
    []) as FrontOfficeReservation[];
  const today = hotelToday(hotel.timezone);

  const create = params.selected === "new";
  const selected = create
    ? undefined
    : reservations.find((reservation) => reservation.id === params.selected);
  const drawerOpen = Boolean(create || selected);

  const labels: ReservationListLabels = {
    status: t.status,
    housekeeping: t.housekeepingStatus,
    headers: {
      status: t.reservations.headers.status,
      arrival: t.reservations.headers.arrival,
      departure: t.reservations.headers.departure,
      room: t.reservations.headers.room,
      guest: t.reservations.headers.guest,
      nights: t.reservations.headers.nights,
      adults: t.reservations.headers.adults,
      children: t.reservations.headers.children,
      housekeeping: t.reservations.headers.housekeeping,
      actions: t.reservations.headers.actions,
    },
    sort: t.reservations.sort,
    filters: t.reservations.filters,
    search: t.common.search,
    searchPlaceholder: t.reservations.searchPlaceholder,
    newReservation: t.reservations.newReservation,
    noMatch: t.reservations.noMatch,
    columns: t.reservations.columns,
    reset: t.reservations.reset,
    previous: t.common.previous,
    quick: {
      today: t.common.today,
      tomorrow: t.reservations.quick.tomorrow,
      thisWeek: t.reservations.quick.thisWeek,
      vip: t.guests.vip,
      repeat: t.reservations.quick.repeat,
      dueOut: t.reservations.quick.dueOut,
    },
    stats: {
      total: t.reservations.stats.total,
      arrivals: t.reservations.stats.arrivals,
      departures: t.reservations.stats.departures,
      inHouse: t.reservations.stats.inHouse,
      vip: t.reservations.stats.vip,
    },
    next: t.common.next,
    filter: t.common.filter,
  };

  return (
    <div className="space-y-4">
      <header>
        <p className="text-xs font-semibold uppercase tracking-[0.22em] text-blue-700">
          {t.reservations.eyebrow}
        </p>
        <h1 className="text-2xl font-bold sm:text-3xl">
          {t.reservations.title}
        </h1>
      </header>
      {params.error ? (
        <p className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          {params.error}
        </p>
      ) : null}
      {queryError ? (
        <p className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          {t.reservations.loadError(queryError.message)}
        </p>
      ) : null}
      <div
        className={
          drawerOpen ? "grid gap-4 xl:grid-cols-[minmax(0,1fr)_24rem]" : ""
        }
      >
        <div className="min-w-0">
          <ReservationsList
            key={params.filter ?? "all"}
            reservations={reservations}
            today={today}
            selectedId={selected?.id}
            labels={labels}
            initialFilter={toReservationFilter(params.filter)}
          />
        </div>
        {create ? (
          <CreateDrawer
            rooms={rooms}
            guests={guests}
            closeHref="/reservations"
            t={t}
            defaultGuestId={params.guest}
            hotelId={hotel.id}
          />
        ) : selected ? (
          <ReservationSummaryDrawer
            reservation={selected}
            closeHref="/reservations"
            t={t}
          />
        ) : null}
      </div>
    </div>
  );
}

function toReservationFilter(value: string | undefined) {
  const filters = [
    "all",
    "arrivals",
    "departures",
    "in_house",
    "future",
    "checked_out",
    "cancelled",
    "no_show",
  ] as const;
  return filters.includes(value as (typeof filters)[number])
    ? (value as (typeof filters)[number])
    : "all";
}

function ReservationSummaryDrawer({
  reservation,
  closeHref,
  t,
}: {
  reservation: FrontOfficeReservation;
  closeHref: string;
  t: Awaited<ReturnType<typeof getTranslations>>;
}) {
  return (
    <aside className="sticky top-20 h-fit max-w-[420px] space-y-3 rounded-2xl border bg-white p-5 shadow-soft">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-blue-700">
            {t.workspace.quickSummary}
          </p>
          <h2 className="text-xl font-bold">
            {formatGuestName(reservation.guests)}
          </h2>
        </div>
        <Button asChild variant="ghost" size="sm" href={closeHref}>
          {t.common.close}
        </Button>
      </div>
      <div className="grid gap-2 text-sm">
        {[
          [t.reservations.headers.status, t.status[reservation.status]],
          [t.reservations.headers.arrival, reservation.check_in],
          [t.reservations.headers.departure, reservation.check_out],
          [t.reservations.headers.room, reservation.rooms?.number ?? "—"],
          [t.workspace.fields.balance, "—"],
          [t.common.paymentStatus, "—"],
          [t.guests.vip, reservation.guests?.vip ? t.common.yes : t.common.no],
        ].map(([label, value]) => (
          <div key={label} className="rounded-xl border bg-slate-50 px-3 py-2">
            <p className="text-xs font-semibold uppercase text-muted-foreground">
              {label}
            </p>
            <p className="font-medium">{value}</p>
          </div>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">
        {t.reservations.clickRowHint}
      </p>
    </aside>
  );
}
