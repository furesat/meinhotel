import { ReceptionDesk } from "@/components/front-office/reception-desk";
import { DeskAccount } from "@/components/front-office/desk-account";
import { deskFilters, type DeskFilter } from "@/lib/front-office/desk";
import { NoHotelState } from "@/components/no-hotel-state";
import { ReceptionScreen } from "@/components/front-office/reception-screen";
import { getCurrentHotel, requireUser } from "@/lib/auth";
import { addDays } from "@/lib/calendar/date-range";
import {
  hotelToday,
  type FrontOfficeGuest,
  type FrontOfficeReservation,
  type FrontOfficeRoom,
} from "@/lib/front-office/metrics";
import {
  buildReservationFolioBalances,
  type ReservationBalanceEntry,
  type ReservationBalancePayment,
} from "@/lib/payments/folio";
import { createClient } from "@/lib/supabase/server";
import type { RoomBlock } from "@/lib/housekeeping/room-blocks";
import { readGuestRequirements } from "@/lib/front-office/guest-requirements";
import { readReservationDefaults } from "@/lib/front-office/reservation-defaults";
import { getAppLanguage } from "@/lib/i18n";
import { deskStrings } from "@/lib/front-office/desk-i18n";

export async function generateMetadata() {
  const language = await getAppLanguage();
  return { title: `${deskStrings[language].title} | MeinHotel` };
}

export default async function ReceptionPage({ searchParams }: { searchParams: Promise<{selected?: string; filter?: string; error?: string; invoice?: string}> }) {
  const params = await searchParams;
  const language = await getAppLanguage();
  const desk = deskStrings[language];
  const filter = deskFilters.includes(params.filter as DeskFilter) ? params.filter! : 'today';
  const selectedId = params.selected && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(params.selected) ? params.selected : null;
  const user = await requireUser();
  const hotel = await getCurrentHotel(user.id);
  if (!hotel) return <NoHotelState />;

  const today = hotelToday(hotel.timezone);
  const visibleEnd = addDays(today, 14);
  const supabase = await createClient();
  const queryStart =
    process.env.NODE_ENV === "development" ? performance.now() : 0;
  const [roomsResult, reservationsResult, guestsResult, blocksResult] = await Promise.all([
    supabase
      .from("rooms")
      .select(
        "id, number, floor, housekeeping_status, category_id, room_categories(id, name, code, max_occupancy, base_price_cents)",
      )
      .eq("hotel_id", hotel.id)
      .order("floor", { ascending: true, nullsFirst: false })
      .order("number", { ascending: true }),
    supabase
      .from("reservations")
      .select(
        "id, room_id, primary_guest_id, status, check_in, check_out, adults, children, notes, folio_locked, rooms(id, number, housekeeping_status, room_categories(code, name)), guests(id, first_name, last_name, email, phone, nationality, vip, blacklist, internal_warning), reservation_guests(guest_id, guests(id, first_name, last_name, email, phone, vip, internal_warning))",
      )
      .eq("hotel_id", hotel.id)
      .lt("check_in", visibleEnd)
      // Also expected guests whose whole stay is already in the past: they
      // were never checked in nor marked no-show and would otherwise vanish.
      .or(`check_out.gte.${today},status.eq.checked_in,and(status.eq.confirmed,check_in.lt.${today})`)
      .order("check_in", { ascending: true }),
    supabase
      .from("guests")
      .select(
        "id, first_name, last_name, email, phone, vip, blacklist, internal_warning",
      )
      .eq("hotel_id", hotel.id)
      .order("last_name")
      .limit(1000),
    // Active out-of-order periods for the timeline (the date picker can move
    // months ahead, so every current/future block is loaded; missing table →
    // none, never an error on this screen).
    (supabase.from("room_blocks" as never) as unknown as {
      select: (columns: string) => ReturnType<typeof supabase.from>;
    })
      .select("id, room_id, start_date, end_date, kind, reason, released_at")
      .eq("hotel_id", hotel.id)
      .is("released_at", null)
      .gt("end_date", addDays(today, -31))
      .limit(1000),
  ]);
  const roomBlocks = (blocksResult.error ? [] : (blocksResult.data ?? [])) as RoomBlock[];
  // Folio balances are only shown for the reservations in the visible window,
  // so scope the payments/folio queries to those ids instead of fetching the
  // hotel's entire payment history (which grows without bound over time).
  const visibleReservationIds = (reservationsResult.data ?? []).map(
    (reservation: { id: string }) => reservation.id,
  );
  const [paymentsResult, folioResult] = visibleReservationIds.length
    ? await Promise.all([
        supabase
          .from("payments")
          .select("reservation_id, type, amount_cents")
          .eq("hotel_id", hotel.id)
          .in("reservation_id", visibleReservationIds),
        (supabase.from("folio_entries" as never) as unknown as {
          select: (columns: string) => ReturnType<typeof supabase.from>;
        })
          .select("reservation_id, entry_type, amount_cents")
          .eq("hotel_id", hotel.id)
          .in("reservation_id", visibleReservationIds),
      ])
    : [
        { data: [], error: null },
        { data: [], error: null },
      ];

  if (process.env.NODE_ENV === "development")
    console.info(
      "pms:reception-supabase-query",
      Math.round(performance.now() - queryStart),
    );
  const queryError =
    roomsResult.error ??
    reservationsResult.error ??
    guestsResult.error ??
    paymentsResult.error ??
    folioResult.error;
  const rooms = (roomsResult.data ?? []) as FrontOfficeRoom[];
  const reservations = (
    (reservationsResult.data ?? []) as FrontOfficeReservation[]
  ).map((reservation) => ({
    ...reservation,
    isLocked: Boolean(reservation.isLocked ?? reservation.folio_locked),
  }));
  const guests = (guestsResult.data ?? []) as FrontOfficeGuest[];
  const folioBalances = buildReservationFolioBalances(
    (paymentsResult.data ?? []) as ReservationBalancePayment[],
    (folioResult.data ?? []) as ReservationBalanceEntry[],
  );

  return (
    <div className="space-y-3">
      {queryError ? (
        <p className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          {desk.screenLoadError}: {queryError.message}
        </p>
      ) : null}
      <ReceptionDesk reservations={reservations} today={today} hotelId={hotel.id}>
      <ReceptionScreen
        today={today}
        hotelId={hotel.id}
        rooms={rooms}
        guests={guests}
        reservations={reservations}
        currency={hotel.currency}
        folioBalances={folioBalances}
        guestReq={readGuestRequirements((hotel as { settings?: unknown }).settings)}
        defaultAdults={readReservationDefaults((hotel as { settings?: unknown }).settings).adults ?? 1}
        roomBlocks={roomBlocks}
      />
      </ReceptionDesk>
      {selectedId && <DeskAccount hotelId={hotel.id} currency={hotel.currency} settings={hotel.settings} timezone={hotel.timezone} selectedId={selectedId} filter={filter} errorMessage={params.error} invoiceId={params.invoice && /^[0-9a-f-]{36}$/i.test(params.invoice) ? params.invoice : undefined} />}
    </div>
  );
}
