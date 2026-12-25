/* eslint-disable @typescript-eslint/no-explicit-any */
import { countryLabel } from "@/lib/geo/countries";
import { loadBalanceRows } from "@/server/payments/reservation-balances";
import { fetchAllRows } from "@/lib/supabase/fetch-all";
import { formatHotelDateRange, hotelDateOf } from "@/lib/dates/format";
import { getCurrentHotel, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getAppLanguage, getTranslations } from "@/lib/i18n";
import { translateActionMessage } from "@/lib/messages/action-messages";
import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  ReservationsCenter,
  type ReservationRow,
} from "@/components/front-office/reservations-center";
import { dateNights } from "@/lib/front-office/metrics";
import { buildAvailableRoomOptions, selectableRoomOptions } from "@/lib/front-office/room-availability";
import {
  buildReservationFolioBalances,
} from "@/lib/payments/folio";
import {
  CreateDrawer,
  ReservationDetail,
} from "@/components/front-office/reservation-detail";
import { MoveDatesForm } from "@/components/front-office/move-dates-form";
import { readGuestRequirements } from "@/lib/front-office/guest-requirements";
import { loadReservationOccupants } from "@/server/actions/reservation-occupants";
import { buildEditOccupantsInitial, type EditOccupantsInitial } from "@/lib/front-office/edit-occupants-initial";
import type { EditPricingSeed } from "@/components/front-office/edit-reservation-occupants-mount";
import { readCancellationPolicy, readReservationDefaults, readReservationRequirements } from "@/lib/front-office/reservation-defaults";
import { Modal } from "@/components/ui/modal";
import { formatGuestName } from "@/components/front-office-utils";
import {
  hotelToday,
  type FrontOfficeGuest,
  type FrontOfficeReservation,
} from "@/lib/front-office/metrics";
import type { Invoice, Payment } from "@/types/domain";
import { loadInvoicedFolioEntryIds } from "@/server/invoices/folio-links";

// The list query intentionally skips reservation_guests: with up to 2000 rows
// the nested join dominated the page's load time, and only the opened
// reservation's detail view needs the extra occupants (fetched separately).
const reservationSelectWithDefinitions =
  "id, room_id, primary_guest_id, status, check_in, check_out, adults, children, notes, created_at, folio_locked, board_type_id, rate_type_id, agency_id, market_id, segment_id, source_id, rate_plan_id, cancellation_reason_id, cancellation_note, cancelled_at, rooms(id, number, housekeeping_status), guests(id, first_name, last_name, email, phone, date_of_birth, nationality, vip, blacklist, internal_warning, document_number, company_name, notes)";
const reservationSelectBase =
  "id, room_id, primary_guest_id, status, check_in, check_out, adults, children, notes, created_at, folio_locked, rooms(id, number, housekeeping_status), guests(id, first_name, last_name, email, phone, date_of_birth, nationality, vip, blacklist, internal_warning, document_number, company_name, notes)";

function isMissingDefinitionSchemaError(error?: { message?: string } | null) {
  const message = error?.message ?? "";
  const mentionsDefinitionTable =
    /\b(?:board_types|rate_types|agencies|markets|segments|source_codes|reasons)\b/i.test(message);
  return (
    /column .*\.(?:board_type_id|rate_type_id|agency_id|market_id|segment_id|source_id|cancellation_reason_id|cancellation_note|cancelled_at) does not exist/i.test(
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
  const read = (columns: string) =>
    fetchAllRows<any>(
      (from, to) =>
        (supabase.from("reservations") as any)
          .select(columns)
          .eq("hotel_id", hotelId)
          .order("check_in", { ascending: false })
          .order("id")
          .range(from, to),
      2000,
    );
  const withDefinitions = await read(reservationSelectWithDefinitions);
  if (!isMissingDefinitionSchemaError(withDefinitions.error))
    return withDefinitions;
  return read(reservationSelectBase);
}

async function loadDefinitionOptions(
  supabase: Awaited<ReturnType<typeof createClient>>,
  table: "board_types" | "rate_types" | "rate_plans" | "agencies" | "markets" | "segments" | "source_codes",
  hotelId: string,
) {
  const query = (supabase.from(table as never) as any)
    .select("id, code, name")
    .eq("hotel_id", hotelId)
    .order("code");
  const result = table === "rate_plans" ? await query.eq("active", true) : await query.eq("is_active", true);
  return isMissingDefinitionSchemaError(result.error)
    ? { data: [], error: null }
    : result;
}

// Active cancellation-flavoured reasons for the cancel / no-show pickers.
async function loadCancelReasons(
  supabase: Awaited<ReturnType<typeof createClient>>,
  hotelId: string,
) {
  const result = await (supabase.from("reasons" as never) as any)
    .select("id, code, name, reason_type")
    .eq("hotel_id", hotelId)
    .eq("is_active", true)
    .in("reason_type", ["cancellation", "no_show", "other"])
    .order("code");
  return isMissingDefinitionSchemaError(result.error)
    ? { data: [], error: null }
    : result;
}

type Params = {
  error?: string;
  /** Success confirmation from a Server Action (e.g. "3 nights posted · …"). */
  notice?: string;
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
  // Member role for role-gated UI (hotel-shared view profiles). RLS remains
  // the real boundary — this only controls what the toolbar offers.
  const { data: memberRow } = await supabase
    .from("hotel_members")
    .select("role")
    .eq("hotel_id", hotel.id)
    .eq("user_id", user.id)
    .maybeSingle();
  const currentUserRole = memberRow?.role ?? "";
  // The open reservation's id is known from the URL before any query runs, so
  // the list queries and the detail-drawer queries fire as one parallel stage
  // instead of a waterfall — this page is also the redirect target of every
  // folio posting, so each avoided stage directly shortens the posting wait.
  const selectedId =
    params.selected && params.selected !== "new" ? params.selected : undefined;
  const [
    [
      roomsResult,
      guestsResult,
      reservationsResult,
      boardTypesResult,
      rateTypesResult,
      agenciesResult,
      ratePlansResult,
      marketsResult,
      segmentsResult,
      sourceCodesResult,
      cancelReasonsResult,
    ],
    detailResults,
  ] = await Promise.all([
    Promise.all([
      supabase
        .from("rooms")
        .select(
          "id, number, floor, housekeeping_status, room_categories(code, name)",
        )
        .eq("hotel_id", hotel.id)
        .order("number"),
      supabase
        .from("guests")
        .select(
          "id, first_name, last_name, email, phone, date_of_birth, nationality, vip, blacklist, internal_warning, document_number, company_name, notes",
        )
        .eq("hotel_id", hotel.id)
        .order("last_name")
        .limit(1000),
      loadReservations(supabase, hotel.id),
      loadDefinitionOptions(supabase, "board_types", hotel.id),
      loadDefinitionOptions(supabase, "rate_types", hotel.id),
      loadDefinitionOptions(supabase, "agencies", hotel.id),
      loadDefinitionOptions(supabase, "rate_plans", hotel.id),
      loadDefinitionOptions(supabase, "markets", hotel.id),
      loadDefinitionOptions(supabase, "segments", hotel.id),
      loadDefinitionOptions(supabase, "source_codes", hotel.id),
      loadCancelReasons(supabase, hotel.id),
    ] as const),
    selectedId
      ? Promise.all([
          supabase
            .from("payments")
            .select("*")
            .eq("hotel_id", hotel.id)
            .eq("reservation_id", selectedId)
            .order("paid_at", { ascending: false }),
          supabase
            .from("invoices")
            .select(
              "id, invoice_number, type, status, total_gross_cents, currency, issued_at, created_at",
            )
            .eq("hotel_id", hotel.id)
            .eq("reservation_id", selectedId)
            .order("created_at", { ascending: false }),
          (supabase.from("folio_entries" as never) as any)
            .select(
              // `source` lets buildFolio suppress the accommodation twin of an
              // already-issued invoice instead of charging the room twice.
              "id, entry_type, description, amount_cents, posting_date, invoice_id, payment_id, notes, target_window, source",
            )
            .eq("hotel_id", hotel.id)
            .eq("reservation_id", selectedId)
            .order("posting_date", { ascending: false }),
          (supabase.from("room_stays" as never) as any)
            .select("id, room_id, check_in, check_out, status, rooms(id, number), stay_guests(id, guest_id, role, occupant_status, age_at_checkin, arrival_date, departure_date, folio_window, guests(id, first_name, last_name, email), guest_cards(id, completion_status, missing_required_fields))")
            .eq("hotel_id", hotel.id)
            .eq("reservation_id", selectedId)
            .order("check_in"),
          (supabase.from("products") as any)
            .select("id, code, name, kind, unit_price_gross_cents, price_gross_cents, is_active, revenue_codes(tax_rates(rate_percent))")
            .eq("hotel_id", hotel.id)
            .eq("is_active", true)
            .order("name"),
          supabase
            .from("reservation_guests")
            .select(
              "guest_id, guests(id, first_name, last_name, email, phone, date_of_birth, nationality, vip, blacklist, internal_warning, document_number, company_name, notes)",
            )
            .eq("reservation_id", selectedId),
          (supabase.from("reservation_pricing" as never) as any)
            .select("*, reservation_night_prices(*)")
            .eq("hotel_id", hotel.id)
            .eq("reservation_id", selectedId)
            .maybeSingle(),
        ] as const)
      : Promise.resolve(null),
  ]);
  const balanceRows = await loadBalanceRows(supabase, hotel.id, (reservationsResult.data ?? []).map((r: { id: string }) => r.id));
  const queryError =
    balanceRows.error ??
    roomsResult.error ??
    guestsResult.error ??
    reservationsResult.error ??
    boardTypesResult.error ??
    rateTypesResult.error ??
    agenciesResult.error ??
    ratePlansResult.error ??
    marketsResult.error ??
    segmentsResult.error ??
    sourceCodesResult.error;
  const rooms = roomsResult.data ?? [];
  const guests = (guestsResult.data ?? []) as FrontOfficeGuest[];
  const reservations = (reservationsResult.data ??
    []) as unknown as FrontOfficeReservation[];
  const today = hotelToday(hotel.timezone);
  const language = await getAppLanguage();
  const boardTypes = boardTypesResult.data ?? [];
  const rateTypes = rateTypesResult.data ?? [];
  const agencies = agenciesResult.data ?? [];
  const ratePlans = ratePlansResult.data ?? [];
  const markets = marketsResult.data ?? [];
  const segments = segmentsResult.data ?? [];
  const sources = sourceCodesResult.data ?? [];
  const cancelReasons = cancelReasonsResult.data ?? [];
  const guestReq = readGuestRequirements((hotel as { settings?: unknown }).settings);
  const resDefaults = readReservationDefaults((hotel as { settings?: unknown }).settings);
  const resRequirements = readReservationRequirements((hotel as { settings?: unknown }).settings);
  const cancelPolicy = readCancellationPolicy((hotel as { settings?: unknown }).settings);
  const activeTab = normalizeReservationTab(params.tab);

  // Build the smart Reservation Center rows from real data.
  const folioBalances = buildReservationFolioBalances(
    balanceRows.payments,
    balanceRows.entries,
  );
  const roomInfo = new Map<
    string,
    { number: string; floor: number | null; hk: string | null; type: string | null }
  >();
  for (const room of rooms as any[]) {
    const cat = Array.isArray(room.room_categories)
      ? room.room_categories[0]
      : room.room_categories;
    roomInfo.set(room.id, {
      number: String(room.number),
      floor:
        room.floor ??
        (room.number != null && !Number.isNaN(Number(room.number))
          ? Math.floor(Number(room.number) / 100)
          : null),
      hk: room.housekeeping_status ?? null,
      type: cat?.code ?? cat?.name ?? null,
    });
  }
  const agencyName = new Map<string, string>();
  for (const a of agencies as any[]) agencyName.set(a.id, a.name ?? a.code ?? "");
  const centerRows: ReservationRow[] = (reservations as any[]).map((r) => {
    const info = r.room_id ? roomInfo.get(r.room_id) : undefined;
    const g = r.guests;
    const guestName = formatGuestName(g);
    const channel = r.agency_id
      ? `Acente · ${agencyName.get(r.agency_id) ?? "—"}`
      : "Direkt";
    return {
      id: r.id,
      status: r.status,
      checkIn: r.check_in,
      checkOut: r.check_out,
      nights: dateNights(r.check_in, r.check_out),
      roomId: r.room_id ?? null,
      roomNumber: info?.number ?? null,
      roomType: info?.type ?? null,
      floor: info?.floor ?? null,
      hkStatus: info?.hk ?? null,
      guest: guestName,
      lastName: g?.last_name ?? guestName,
      vip: Boolean(g?.vip),
      blacklist: Boolean(g?.blacklist),
      warning: Boolean(g?.internal_warning),
      hasNote: Boolean((r.notes && r.notes.trim()) || g?.internal_warning),
      adults: r.adults ?? 0,
      children: r.children ?? 0,
      balanceCents: folioBalances[r.id]?.balance ?? 0,
      channel,
      email: g?.email ?? "",
      phone: g?.phone ?? "",
      // The hotel's calendar day first (the stored instant is UTC), then the instant to keep the order within a day.
      createdAt: r.created_at ? `${hotelDateOf(r.created_at, hotel.timezone)}T${r.created_at}` : null,
      nationality: countryLabel(g?.nationality, language) || null,
      folioLocked: Boolean(r.folio_locked),
    };
  });

  const create = params.selected === "new";
  let selected = create
    ? undefined
    : reservations.find((reservation) => reservation.id === params.selected);
  const moveDatesReservation = params.moveDates
    ? reservations.find((r) => r.id === params.moveDates)
    : undefined;
  // #16: the detail drawer (room-assignment cards + the edit form's room select)
  // is offered ONLY rooms that are selectable for THIS reservation's fixed dates,
  // excluding the reservation itself so its current room stays visible. Static
  // filtering is correct here because an existing reservation's dates are fixed;
  // the reception quick-create dialog does the reactive equivalent client-side.
  const detailRooms = selected
    ? (() => {
        const selectableIds = new Set(
          selectableRoomOptions(
            buildAvailableRoomOptions(
              rooms,
              reservations.map((r) => ({
                reservation_id: r.id,
                room_id: r.room_id,
                status: r.status,
                source: "reservation" as const,
                check_in: r.check_in,
                check_out: r.check_out,
              })),
              { from: selected.check_in, to: selected.check_out, excludeReservationId: selected.id },
            ),
          ).map((option) => option.id),
        );
        return rooms.filter((room) => selectableIds.has(room.id));
      })()
    : rooms;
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
  let selectedPricing: any = null;
  let invoicedFolioEntryIds: string[] = [];
  if (selected && detailResults) {
    // Every workspace tab is rendered up front (tab switching is client-side
    // and instant), so the full detail context is always loaded — fetched in
    // the single parallel stage above, scoped to this one reservation.
    const [paymentsResult, invoicesResult, folioEntriesResult, roomStaysResult, productsResult, occupantsResult, pricingResult] =
      detailResults;
    selected = {
      ...selected,
      reservation_guests: ((occupantsResult as any).data ?? []) as FrontOfficeReservation["reservation_guests"],
    };
    selectedPayments = (paymentsResult.data ?? []) as Payment[];
    selectedInvoices = (invoicesResult.data ?? []) as typeof selectedInvoices;
    invoicedFolioEntryIds = [...(await loadInvoicedFolioEntryIds(supabase, hotel.id, selectedInvoices))];
    selectedFolioEntries = (folioEntriesResult.data ??
      []) as typeof selectedFolioEntries;
    selectedRoomStays = roomStaysResult.data ?? [];
    selectedPricing = (pricingResult as any).error ? null : ((pricingResult as any).data ?? null);
    products = ((productsResult as any).error ? [] : (((productsResult as any).data ?? []) as any[])).map((p: any) => ({
      id: p.id,
      code: p.code,
      name: p.name,
      price_gross_cents: p.price_gross_cents ?? p.unit_price_gross_cents ?? 0,
      unit_price_gross_cents: p.unit_price_gross_cents ?? 0,
      tax_rate_percent: Number(p.revenue_codes?.tax_rates?.rate_percent ?? 0),
    }));
  }
  // Live occupant edit seed for the open reservation (Guest tab). The persisted
  // occupant context (primary + accompanying stable slots + stay nationality/DOB)
  // and the optimistic-concurrency version are loaded here so the panel mounts in
  // the real reservation UI. A failed load simply hides the panel.
  let editOccupants: EditOccupantsInitial | null = null;
  if (selected) {
    const loaded = await loadReservationOccupants(selected.id);
    if (loaded.ok) {
      editOccupants = buildEditOccupantsInitial(
        {
          id: selected.id,
          roomId: selected.room_id ?? null,
          roomNumber: (selected.rooms as { number?: string | null } | null)?.number ?? null,
          checkIn: selected.check_in,
          checkOut: selected.check_out,
          adults: loaded.adults,
          children: loaded.children,
          updatedAt: loaded.updatedAt,
          occupants: loaded.occupants,
        },
        hotel.id,
      );
    }
  }
  // Commercial fields + last saved total that seed the live price preview in the
  // Guest tab. The preview action re-derives everything server-side; this only
  // supplies the reservation's current agency/board/market/… and old total.
  let editOccupantsPricing: EditPricingSeed | null = null;
  if (selected && editOccupants) {
    const { data: pricingRow } = await (supabase.from("reservation_pricing" as never) as any)
      .select("total_cents, snapshot_version")
      .eq("hotel_id", hotel.id)
      .eq("reservation_id", selected.id)
      .maybeSingle();
    const r = selected as any;
    editOccupantsPricing = {
      roomTypeId: null,
      agencyId: r.agency_id ?? null,
      ratePlanId: r.rate_plan_id ?? null,
      contractId: null,
      boardTypeId: r.board_type_id ?? null,
      rateTypeId: r.rate_type_id ?? null,
      marketId: r.market_id ?? null,
      segmentId: r.segment_id ?? null,
      source: r.source_id ?? null,
      nationality: selected.guests?.nationality ?? null,
      previousTotalCents: pricingRow?.total_cents ?? null,
      snapshotVersion: Number(pricingRow?.snapshot_version ?? 0),
    };
  }

  // Inside an open window the answer belongs in that window: on the page behind
  // it nobody would see why a save or check-out was refused.
  const feedback = (
    <>
      {params.error ? (
        <p className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          {translateActionMessage(params.error, language)}
        </p>
      ) : null}
      {params.notice ? (
        <p
          data-testid="reservation-notice"
          className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700"
        >
          {translateActionMessage(params.notice, language)}
        </p>
      ) : null}
    </>
  );

  return (
    <div className="space-y-4">
      {create || selected || moveDatesReservation ? null : feedback}
      {queryError ? (
        <p className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          {t.reservations.loadError(queryError.message)}
        </p>
      ) : null}
      <div className="min-w-0">
        <ReservationsCenter
          rows={centerRows}
          today={today}
          currency={hotel.currency}
          hotelId={hotel.id}
          currentUserRole={currentUserRole}
        />
      </div>
      {create ? (
        <Modal
          title={t.reservations.newReservation}
          closeHref="/reservations"
          closeLabel={t.common.close}
          size="lg"
        >
          {feedback}
          <CreateDrawer
            rooms={rooms}
            guests={guests}
            t={t}
            defaultGuestId={params.guest}
            hotelId={hotel.id}
            boardTypes={boardTypes}
            rateTypes={rateTypes}
            agencies={agencies}
            ratePlans={ratePlans}
            markets={markets}
            segments={segments}
            sources={sources}
            guestReq={guestReq}
            resDefaults={resDefaults}
            resRequirements={resRequirements}
          />
        </Modal>
      ) : selected ? (
        <Modal
          title={formatGuestName(selected.guests)}
          subtitle={`${t.reservationForm.room} ${selected.rooms?.number ?? "—"} · ${formatHotelDateRange(selected.check_in, selected.check_out, language)}`}
          closeHref="/reservations"
          closeLabel={t.common.close}
          size="workspace"
        >
          {feedback}
          <ReservationDetail
            reservation={selected}
            rooms={detailRooms}
            guests={guests}
            t={t}
            payments={selectedPayments}
            invoices={selectedInvoices}
            folioEntries={selectedFolioEntries}
            invoicedFolioEntryIds={invoicedFolioEntryIds}
            language={language}
            hotelCurrency={hotel.currency}
            cashSettings={hotel.settings}
            boardTypes={boardTypes}
            rateTypes={rateTypes}
            agencies={agencies}
            ratePlans={ratePlans}
            markets={markets}
            segments={segments}
            sources={sources}
            resRequirements={resRequirements}
            cancelReasons={cancelReasons}
            cancelReasonRequired={cancelPolicy.reasonRequired}
            activeTab={activeTab}
            roomStays={selectedRoomStays}
            products={products}
            today={today}
            timezone={hotel.timezone}
            pricing={selectedPricing}
            hotelId={hotel.id}
            guestReq={guestReq}
            editOccupants={editOccupants}
            editOccupantsPricing={editOccupantsPricing}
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
          {feedback}
          <MoveDatesForm reservation={moveDatesReservation} t={t} />
        </Modal>
      ) : null}
    </div>
  );
}

function normalizeReservationTab(value: string | undefined) {
  const tabs = ["info", "guest", "folio", "pricing", "invoices", "payments", "notes", "history"] as const;
  return tabs.includes(value as (typeof tabs)[number]) ? (value as (typeof tabs)[number]) : "info";
}
