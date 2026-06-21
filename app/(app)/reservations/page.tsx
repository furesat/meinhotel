/* eslint-disable @typescript-eslint/no-explicit-any */
import { getCurrentHotel, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getAppLanguage, getTranslations } from "@/lib/i18n";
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
import {
  CreateDrawer,
  ReservationDetail,
} from "@/components/front-office/reservation-detail";
import { MoveDatesForm } from "@/components/front-office/move-dates-form";
import { Modal } from "@/components/ui/modal";
import { formatGuestName } from "@/components/front-office-utils";
import {
  hotelToday,
  type FrontOfficeGuest,
  type FrontOfficeReservation,
} from "@/lib/front-office/metrics";
import type { Invoice, Payment } from "@/types/domain";

const reservationSelectWithDefinitions =
  "id, room_id, primary_guest_id, status, check_in, check_out, adults, children, notes, created_at, folio_locked, board_type_id, rate_type_id, agency_id, rooms(id, number, housekeeping_status), guests(id, first_name, last_name, email, phone, date_of_birth, nationality, vip, blacklist, internal_warning, document_number, company_name, notes), reservation_guests(guest_id, guests(id, first_name, last_name, email, phone, date_of_birth, nationality, vip, blacklist, internal_warning, document_number, company_name, notes))";
const reservationSelectBase =
  "id, room_id, primary_guest_id, status, check_in, check_out, adults, children, notes, created_at, folio_locked, rooms(id, number, housekeeping_status), guests(id, first_name, last_name, email, phone, date_of_birth, nationality, vip, blacklist, internal_warning, document_number, company_name, notes), reservation_guests(guest_id, guests(id, first_name, last_name, email, phone, date_of_birth, nationality, vip, blacklist, internal_warning, document_number, company_name, notes))";

function isMissingDefinitionSchemaError(error?: { message?: string } | null) {
  const message = error?.message ?? "";
  const mentionsDefinitionTable =
    /\b(?:board_types|rate_types|agencies)\b/i.test(message);
  return (
    /column .*\.(?:board_type_id|rate_type_id|agency_id) does not exist/i.test(
      message,
    ) ||
    (mentionsDefinitionTable &&
      /(?:does not exist|schema cache|could not find)/i.test(message))
  );
}

async function loadReservations(
  supabase: Awaited<ReturnType<typeof createClient>>,
  hotelId: string,
) {
  const withDefinitions = await (supabase.from("reservations") as any)
    .select(reservationSelectWithDefinitions)
    .eq("hotel_id", hotelId)
    .order("check_in", { ascending: false })
    .limit(2000);
  if (!isMissingDefinitionSchemaError(withDefinitions.error))
    return withDefinitions;
  return (supabase.from("reservations") as any)
    .select(reservationSelectBase)
    .eq("hotel_id", hotelId)
    .order("check_in", { ascending: false })
    .limit(2000);
}

async function loadDefinitionOptions(
  supabase: Awaited<ReturnType<typeof createClient>>,
  table: "board_types" | "rate_types" | "agencies",
  hotelId: string,
) {
  const result = await (supabase.from(table as never) as any)
    .select("id, code, name")
    .eq("hotel_id", hotelId)
    .eq("is_active", true)
    .order("code");
  return isMissingDefinitionSchemaError(result.error)
    ? { data: [], error: null }
    : result;
}

type Params = {
  error?: string;
  selected?: string;
  guest?: string;
  filter?: string;
  tab?: string;
  moveDates?: string;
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
  const [
    roomsResult,
    guestsResult,
    reservationsResult,
    boardTypesResult,
    rateTypesResult,
    agenciesResult,
  ] = await Promise.all([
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
    loadReservations(supabase, hotel.id),
    loadDefinitionOptions(supabase, "board_types", hotel.id),
    loadDefinitionOptions(supabase, "rate_types", hotel.id),
    loadDefinitionOptions(supabase, "agencies", hotel.id),
  ]);
  const queryError =
    roomsResult.error ??
    guestsResult.error ??
    reservationsResult.error ??
    boardTypesResult.error ??
    rateTypesResult.error ??
    agenciesResult.error;
  const rooms = roomsResult.data ?? [];
  const guests = (guestsResult.data ?? []) as FrontOfficeGuest[];
  const reservations = (reservationsResult.data ??
    []) as unknown as FrontOfficeReservation[];
  const today = hotelToday(hotel.timezone);
  const boardTypes = boardTypesResult.data ?? [];
  const rateTypes = rateTypesResult.data ?? [];
  const agencies = agenciesResult.data ?? [];
  const activeTab = normalizeReservationTab(params.tab);

  const create = params.selected === "new";
  const selected = create
    ? undefined
    : reservations.find((reservation) => reservation.id === params.selected);
  const moveDatesReservation = params.moveDates
    ? reservations.find((r) => r.id === params.moveDates)
    : undefined;
  // Load the folio context (payments + invoices) for the open reservation so the
  // detail drawer shows the real account card, not a placeholder.
  let selectedPayments: Payment[] = [];
  let selectedFolioEntries: import("@/lib/payments/folio").FolioEntry[] = [];
  let selectedRoomStays: any[] = [];
  let selectedInvoices: Pick<
    Invoice,
    | "id"
    | "invoice_number"
    | "type"
    | "status"
    | "total_gross_cents"
    | "currency"
    | "issued_at"
    | "created_at"
  >[] = [];
  let products: any[] = [];
  if (selected) {
    const needsPayments = activeTab === "folio" || activeTab === "payments";
    const needsInvoices = activeTab === "folio" || activeTab === "invoices";
    const needsFolioEntries = activeTab === "folio";
    const needsRoomStays = activeTab === "guest";
    const needsProducts = activeTab === "folio";
    const [paymentsResult, invoicesResult, folioEntriesResult, roomStaysResult, productsResult] =
      await Promise.all([
        needsPayments
          ? supabase
              .from("payments")
              .select("*")
              .eq("hotel_id", hotel.id)
              .eq("reservation_id", selected.id)
              .order("paid_at", { ascending: false })
          : Promise.resolve({ data: [], error: null }),
        needsInvoices
          ? supabase
              .from("invoices")
              .select(
                "id, invoice_number, type, status, total_gross_cents, currency, issued_at, created_at",
              )
              .eq("hotel_id", hotel.id)
              .eq("reservation_id", selected.id)
              .order("created_at", { ascending: false })
          : Promise.resolve({ data: [], error: null }),
        needsFolioEntries
          ? (supabase.from("folio_entries" as never) as any)
              .select(
                "id, entry_type, description, amount_cents, posting_date, invoice_id, payment_id, notes, target_window",
              )
              .eq("hotel_id", hotel.id)
              .eq("reservation_id", selected.id)
              .order("posting_date", { ascending: false })
          : Promise.resolve({ data: [], error: null }),
        needsRoomStays
          ? (supabase.from("room_stays" as never) as any)
              .select("id, room_id, check_in, check_out, status, rooms(id, number), stay_guests(id, guest_id, role, occupant_status, age_at_checkin, arrival_date, departure_date, folio_window, guests(id, first_name, last_name, email), guest_cards(id, completion_status, missing_required_fields))")
              .eq("hotel_id", hotel.id)
              .eq("reservation_id", selected.id)
              .order("check_in")
          : Promise.resolve({ data: [], error: null }),
        needsProducts
          ? (supabase.from("products") as any)
              .select("id, code, name, kind, unit_price_gross_cents, price_gross_cents, is_active, revenue_codes(tax_rates(rate_percent))")
              .eq("hotel_id", hotel.id)
              .eq("is_active", true)
              .order("name")
          : Promise.resolve({ data: [], error: null }),
      ]);
    selectedPayments = (paymentsResult.data ?? []) as Payment[];
    selectedInvoices = (invoicesResult.data ?? []) as typeof selectedInvoices;
    selectedFolioEntries = (folioEntriesResult.data ??
      []) as typeof selectedFolioEntries;
    selectedRoomStays = roomStaysResult.data ?? [];
    products = ((productsResult as any).error ? [] : (((productsResult as any).data ?? []) as any[])).map((p: any) => ({
      id: p.id,
      code: p.code,
      name: p.name,
      price_gross_cents: p.price_gross_cents ?? p.unit_price_gross_cents ?? 0,
      unit_price_gross_cents: p.unit_price_gross_cents ?? 0,
      tax_rate_percent: Number(p.revenue_codes?.tax_rates?.rate_percent ?? 0),
    }));
  }
  const language = await getAppLanguage();

  const labels: ReservationListLabels = {
    status: t.status,
    housekeeping: t.housekeepingStatus,
    menu: t.calendarMenu,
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
    advanced: t.reservations.advanced,
    legend: t.reservations.legend,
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
        <Modal
          title={t.reservations.newReservation}
          closeHref="/reservations"
          closeLabel={t.common.close}
          size="lg"
        >
          <CreateDrawer
            rooms={rooms}
            guests={guests}
            t={t}
            defaultGuestId={params.guest}
            hotelId={hotel.id}
            boardTypes={boardTypes}
            rateTypes={rateTypes}
            agencies={agencies}
          />
        </Modal>
      ) : selected ? (
        <Modal
          title={formatGuestName(selected.guests)}
          subtitle={`${t.reservationForm.room} ${selected.rooms?.number ?? "—"} · ${selected.check_in} → ${selected.check_out}`}
          closeHref="/reservations"
          closeLabel={t.common.close}
          size="workspace"
        >
          <ReservationDetail
            reservation={selected}
            rooms={rooms}
            guests={guests}
            t={t}
            payments={selectedPayments}
            invoices={selectedInvoices}
            folioEntries={selectedFolioEntries}
            language={language}
            hotelCurrency={hotel.currency}
            cashSettings={hotel.settings}
            boardTypes={boardTypes}
            rateTypes={rateTypes}
            agencies={agencies}
            activeTab={activeTab}
            roomStays={selectedRoomStays}
            products={products}
          />
        </Modal>
      ) : moveDatesReservation ? (
        <Modal
          title={t.calendarMenu.moveDates}
          subtitle={`${t.reservationForm.room} ${moveDatesReservation.rooms?.number ?? "—"} · ${formatGuestName(moveDatesReservation.guests)}`}
          closeHref="/reservations"
          closeLabel={t.common.close}
          size="md"
        >
          <MoveDatesForm reservation={moveDatesReservation} t={t} />
        </Modal>
      ) : null}
    </div>
  );
}

function toReservationFilter(value: string | undefined) {
  const filters = [
    "all",
    "all_with_cancel",
    "waiting",
    "reservation",
    "expected_arrivals",
    "arrived_today",
    "expected_departures",
    "departed_today",
    "created_today",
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

function normalizeReservationTab(value: string | undefined) {
  const tabs = ["info", "guest", "folio", "pricing", "invoices", "payments", "notes", "history"] as const;
  return tabs.includes(value as (typeof tabs)[number]) ? (value as (typeof tabs)[number]) : "info";
}
