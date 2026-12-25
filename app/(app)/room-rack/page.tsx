/* eslint-disable @typescript-eslint/no-explicit-any */
import { ActionFeedback, type FeedbackParams } from "@/components/system/action-feedback";
import { HotelDate } from "@/components/i18n/hotel-date";
import Link from "next/link";
import { NoHotelState } from "@/components/no-hotel-state";
import {
  HousekeepingBadge,
  StatusBadge,
  formatGuestName,
  nights,
} from "@/components/front-office-utils";
import { Button } from "@/components/ui/button";
import { ReservationBarMenu, RoomRackCardMenu } from "@/components/front-office/calendar-interactions";
import { Card, CardContent } from "@/components/ui/card";
import { getCurrentHotel, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getAppLanguage, getTranslations } from "@/lib/i18n";
import { currentOrNextBlock, type RoomBlock } from "@/lib/housekeeping/room-blocks";
import { roomBlockStrings } from "@/lib/housekeeping/room-blocks-i18n";
import {
  hotelToday,
  isArrivalToday,
  isDepartureToday,
  isOccupiedOn,
  type FrontOfficeReservation,
  type FrontOfficeRoom,
} from "@/lib/front-office/metrics";
import { changeReservationStatus } from "@/server/actions/reservations";
import { updateRoomHousekeepingStatusAction } from "@/server/actions/rooms";
import { housekeepingStatuses } from "@/types/domain";
import type { Dictionary } from "@/lib/i18n";

type Params = {
  floor?: string;
  category?: string;
  status?: string;
  occupancy?: string;
};
export default async function RoomRackPage({
  searchParams,
}: {
  searchParams: Promise<Params>;
}) {
  const user = await requireUser();
  const hotel = await getCurrentHotel(user.id);
  const params = await searchParams;
  if (!hotel) return <NoHotelState />;
  const t = await getTranslations();
  const today = hotelToday(hotel.timezone);
  const supabase = await createClient();
  const blockStrings = roomBlockStrings[await getAppLanguage()];
  const [roomsResult, reservationsResult, roomStaysResult, blocksResult] = await Promise.all([
    supabase
      .from("rooms")
      .select(
        "id, number, floor, housekeeping_status, room_categories(id, name, code, max_occupancy)",
      )
      .eq("hotel_id", hotel.id)
      .order("floor", { ascending: true, nullsFirst: false })
      .order("number"),
    supabase
      .from("reservations")
      .select(
        "id, room_id, primary_guest_id, status, check_in, check_out, adults, children, notes, rooms(id, number, housekeeping_status), guests(id, first_name, last_name, email, phone)",
      )
      .eq("hotel_id", hotel.id)
      .lte("check_in", today)
      .gte("check_out", today)
      .in("status", ["confirmed", "checked_in"]),
    (supabase.from("room_stays" as never) as any)
      .select(
        "id, reservation_id, room_id, status, check_in, check_out, reservations(id, room_id, primary_guest_id, status, check_in, check_out, adults, children, notes, rooms(id, number, housekeeping_status), guests(id, first_name, last_name, email, phone)), stay_guests(id, role, occupant_status, guest_cards(id, completion_status), guests(id, first_name, last_name, email, phone))",
      )
      .eq("hotel_id", hotel.id)
      .lte("check_in", today)
      .gt("check_out", today)
      .in("status", ["reserved", "in_house"]),
    // Current + upcoming out-of-order periods (missing table → none).
    (supabase.from("room_blocks" as never) as any)
      .select("id, room_id, start_date, end_date, kind, reason, released_at")
      .eq("hotel_id", hotel.id)
      .is("released_at", null)
      .gt("end_date", today)
      .order("start_date")
      .limit(1000),
  ]);
  const roomBlocks = (blocksResult.data ?? []) as RoomBlock[];
  const queryError =
    roomsResult.error ?? reservationsResult.error ?? roomStaysResult.error;
  const reservations = (reservationsResult.data ??
    []) as FrontOfficeReservation[];
  const sourceRooms = (roomsResult.data ?? []) as FrontOfficeRoom[];
  const stayByRoom = buildRackStayMap(
    sourceRooms.map((room) => room.id),
    (roomStaysResult.data ?? []) as any[],
    reservations,
    today,
  );
  const rooms = sourceRooms.filter(
    (room) =>
      (!params.floor || room.floor === params.floor) &&
      (!params.category || room.room_categories?.id === params.category) &&
      (!params.status || room.housekeeping_status === params.status) &&
      (!params.occupancy ||
        (params.occupancy === "occupied"
          ? Boolean(stayByRoom.get(room.id))
          : !stayByRoom.get(room.id))),
  );
  const floors = Array.from(
    new Set(sourceRooms.map((room) => room.floor).filter(Boolean)),
  );
  const categories = sourceRooms.reduce<
    { id: string; name: string; code: string | null }[]
  >((items, room) => {
    const category = room.room_categories;
    if (category?.id && !items.some((item) => item.id === category.id))
      items.push({ id: category.id, name: category.name, code: category.code });
    return items;
  }, []);
  return (
    <div className="space-y-5">
      <ActionFeedback params={params as FeedbackParams} />
      <header>
        <p className="text-xs font-semibold uppercase tracking-[0.22em] text-blue-700">
          {t.roomRack.eyebrow}
        </p>
        <h1 className="text-2xl font-bold sm:text-3xl">{t.roomRack.title}</h1>
        <p className="text-muted-foreground">{t.roomRack.subtitle}</p>
      </header>
      {queryError ? (
        <p className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          {t.roomRack.loadError(queryError.message)}
        </p>
      ) : null}
      <Card>
        <CardContent className="pt-6">
          <form className="grid gap-3 md:grid-cols-5">
            <select
              name="floor"
              defaultValue={params.floor ?? ""}
              aria-label={t.roomRack.allFloors}
              className="h-10 rounded-xl border bg-white px-3 text-sm"
            >
              <option value="">{t.roomRack.allFloors}</option>
              {floors.map((floor) => (
                <option key={floor ?? ""} value={floor ?? ""}>
                  {t.roomRack.floor(floor ?? "")}
                </option>
              ))}
            </select>
            <select
              name="category"
              defaultValue={params.category ?? ""}
              aria-label={t.roomRack.allCategories}
              className="h-10 rounded-xl border bg-white px-3 text-sm"
            >
              <option value="">{t.roomRack.allCategories}</option>
              {categories.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.code ?? category.name}
                </option>
              ))}
            </select>
            <select
              name="status"
              defaultValue={params.status ?? ""}
              aria-label={t.roomRack.allStatuses}
              className="h-10 rounded-xl border bg-white px-3 text-sm"
            >
              <option value="">{t.roomRack.allStatuses}</option>
              {housekeepingStatuses.map((status) => (
                <option key={status} value={status}>
                  {t.housekeepingStatus[status]}
                </option>
              ))}
            </select>
            <select
              name="occupancy"
              defaultValue={params.occupancy ?? ""}
              aria-label={t.roomRack.anyOccupancy}
              className="h-10 rounded-xl border bg-white px-3 text-sm"
            >
              <option value="">{t.roomRack.anyOccupancy}</option>
              <option value="occupied">{t.roomRack.occupied}</option>
              <option value="vacant">{t.roomRack.vacant}</option>
            </select>
            <Button type="submit">{t.common.apply}</Button>
          </form>
        </CardContent>
      </Card>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
        {rooms.map((room) => (
          <RoomRackCard
            key={room.id}
            room={room}
            stay={stayByRoom.get(room.id)}
            today={today}
            hotelId={hotel.id}
            t={t}
            block={currentOrNextBlock(roomBlocks, room.id, today)}
            blockStrings={blockStrings}
          />
        ))}
      </div>
      {!rooms.length ? (
        <p className="rounded-xl border bg-white p-6 text-sm text-muted-foreground">
          {t.roomRack.noMatch}
        </p>
      ) : null}
    </div>
  );
}

function RoomRackCard({
  room,
  stay,
  today,
  hotelId,
  t,
  block,
  blockStrings,
}: {
  block: RoomBlock | null;
  blockStrings: (typeof roomBlockStrings)["tr"];
  room: FrontOfficeRoom;
  stay?: FrontOfficeReservation & {
    roomStay?: any;
    occupantCount?: number;
    guestCardSummary?: string;
  };
  today: string;
  hotelId: string;
  t: Dictionary;
}) {
  const arrivalToday = stay ? isArrivalToday(stay, today) : false;
  const departureToday = stay ? isDepartureToday(stay, today) : false;
  const occupied = stay ? isOccupiedOn(stay, today) : false;
  const card = (
      <Card className="overflow-hidden border-slate-200">
        <CardContent className="p-0">
          <div className="border-b bg-slate-50 p-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs uppercase tracking-wide text-muted-foreground">
                  {room.room_categories?.code ??
                    room.room_categories?.name ??
                    "Room"}
                </p>
                <h2 className="text-4xl font-bold text-slate-900">
                  {room.number}
                </h2>
                <p className="text-sm text-muted-foreground">
                  {t.roomRack.floor(room.floor ?? "—")} · {t.roomRack.capacity}{" "}
                  {room.room_categories?.max_occupancy ?? "—"}
                </p>
              </div>
              <HousekeepingBadge status={room.housekeeping_status} />
            </div>
          </div>
          <div className="space-y-4 p-4">
            <div className="grid grid-cols-2 gap-2 text-sm">
              <Metric
                label={t.roomRack.occupancy}
                value={occupied ? t.roomRack.occupied : t.roomRack.vacant}
              />
              <Metric
                label={t.roomRack.stay}
                value={
                  stay
                    ? t.roomRack.nightsValue(
                        nights(stay.check_in, stay.check_out),
                      )
                    : "—"
                }
              />
              <Metric
                label={t.roomRack.arrival}
                value={arrivalToday ? t.common.today : (stay?.check_in ?? "—")}
              />
              <Metric
                label={t.roomRack.departure}
                value={
                  departureToday ? t.common.today : (stay?.check_out ?? "—")
                }
              />
            </div>
            <div className="rounded-xl border bg-white p-3">
              <p className="text-xs font-semibold uppercase text-muted-foreground">
                {t.roomRack.currentGuest}
              </p>
              <p className="font-medium">
                {stay
                  ? formatGuestName(stay.guests)
                  : t.roomRack.noInHouseGuest}
              </p>
              <p className="text-xs text-muted-foreground">
                {stay?.occupantCount != null
                  ? `${stay.occupantCount} occupants · cards ${stay.guestCardSummary}`
                  : stay
                    ? t.roomRack.guestCounts(stay.adults, stay.children)
                    : t.roomRack.notOccupied}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {stay ? (
                <StatusBadge status={stay.status} />
              ) : (
                <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700">
                  {t.roomRack.available}
                </span>
              )}
              {arrivalToday ? (
                <span className="rounded-full bg-blue-50 px-2.5 py-1 text-xs font-semibold text-blue-700">
                  {t.roomRack.arrivalToday}
                </span>
              ) : null}
              {departureToday ? (
                <span className="rounded-full bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-700">
                  {t.roomRack.departureToday}
                </span>
              ) : null}
              {block ? (
                <Link
                  href="/housekeeping"
                  title={block.reason ?? undefined}
                  className={`rounded-full px-2.5 py-1 text-xs font-semibold ${
                    block.start_date <= today ? "bg-rose-50 text-rose-700" : "bg-slate-100 text-slate-700"
                  }`}
                >
                  {block.start_date <= today ? blockStrings.activeNow : blockStrings.upcoming}:{" "}
                  {blockStrings.kinds[block.kind as keyof typeof blockStrings.kinds] ?? block.kind} · <HotelDate value={block.start_date} to={block.end_date} />
                </Link>
              ) : null}
              {room.housekeeping_status === "out_of_order" ? (
                <span className="rounded-full bg-rose-50 px-2.5 py-1 text-xs font-semibold text-rose-700">
                  {t.roomRack.outOfOrder}
                </span>
              ) : null}
            </div>
            <form
              action={updateRoomHousekeepingStatusAction}
              className="grid grid-cols-[1fr_auto] gap-2"
            >
              <input type="hidden" name="id" value={room.id} />
              <input type="hidden" name="hotel_id" value={hotelId} />
              <select
                name="housekeeping_status"
                defaultValue={room.housekeeping_status}
                aria-label={t.housekeeping.statusFor(room.number)}
                className="h-10 rounded-xl border bg-white px-3 text-sm"
              >
                {housekeepingStatuses.map((status) => (
                  <option key={status} value={status}>
                    {t.housekeepingStatus[status]}
                  </option>
                ))}
              </select>
              <Button type="submit" variant="secondary">
                {t.common.set}
              </Button>
            </form>
            <div className="flex flex-wrap gap-2">
              <Button asChild size="sm" variant="secondary">
                <Link href={`/rooms/${room.id}`}>{t.calendarMenu.openRoom}</Link>
              </Button>
            </div>
            <RoomRackActions stay={stay} t={t} />
          </div>
        </CardContent>
      </Card>
  );
  // Occupied rooms expose the standardized reservation menu (right-click /
  // long-press); vacant rooms keep the room-status menu. Single shared source.
  if (stay) {
    return (
      <ReservationBarMenu
        reservationId={stay.id}
        status={stay.status}
        roomId={stay.room_id}
        checkIn={stay.check_in}
        checkOut={stay.check_out}
        today={today}
        folioLocked={stay.folio_locked}
        guestName={formatGuestName(stay.guests)}
        email={stay.guests?.email}
        phone={stay.guests?.phone}
        labels={t.calendarMenu}
      >
        {card}
      </ReservationBarMenu>
    );
  }
  return (
    <RoomRackCardMenu roomId={room.id} hotelId={hotelId} labels={t.calendarMenu}>
      {card}
    </RoomRackCardMenu>
  );
}

function RoomRackActions({
  stay,
  t,
}: {
  stay?: FrontOfficeReservation;
  t: Dictionary;
}) {
  if (!stay)
    return (
      <div className="flex flex-wrap gap-2">
        <Button asChild size="sm" variant="secondary">
          <Link href="/reception">
            {t.roomRack.createStay}
          </Link>
        </Button>
        <Button type="button" size="sm" variant="secondary" disabled>
          {t.roomRack.noReservation}
        </Button>
      </div>
    );
  return (
    <div className="flex flex-wrap gap-2">
      <Button asChild size="sm" variant="secondary">
        <Link href={`/reservations?selected=${stay.id}`}>
          {t.roomRack.openReservation}
        </Link>
      </Button>
      {stay.status === "confirmed" ? (
        <form action={changeReservationStatus}>
          <input type="hidden" name="id" value={stay.id} />
          <input type="hidden" name="status" value="checked_in" />
          <Button type="submit" size="sm">
            {t.roomRack.checkIn}
          </Button>
        </form>
      ) : null}
      {stay.status === "checked_in" ? (
        <form action={changeReservationStatus}>
          <input type="hidden" name="id" value={stay.id} />
          <input type="hidden" name="status" value="checked_out" />
          <Button type="submit" size="sm">
            {t.roomRack.checkOut}
          </Button>
        </form>
      ) : null}
    </div>
  );
}

function buildRackStayMap(
  roomIds: string[],
  roomStays: any[],
  reservations: FrontOfficeReservation[],
  today: string,
) {
  const map = new Map<
    string,
    FrontOfficeReservation & {
      roomStay?: any;
      occupantCount?: number;
      guestCardSummary?: string;
    }
  >();
  for (const roomId of roomIds) {
    const roomStay = roomStays.find((stay) => stay.room_id === roomId);
    if (roomStay?.reservations) {
      const activeGuests = (roomStay.stay_guests ?? []).filter(
        (guest: any) => guest.occupant_status !== "REMOVED",
      );
      const completedCards = activeGuests.filter((guest: any) =>
        ["COMPLETED", "VERIFIED"].includes(
          guest.guest_cards?.[0]?.completion_status ?? "",
        ),
      ).length;
      map.set(roomId, {
        ...roomStay.reservations,
        roomStay,
        occupantCount: activeGuests.length,
        guestCardSummary: `${completedCards}/${activeGuests.length}`,
      });
      continue;
    }
    const legacy = pickRackReservation(roomId, reservations, today);
    if (legacy) map.set(roomId, legacy);
  }
  return map;
}

function pickRackReservation(
  roomId: string,
  reservations: FrontOfficeReservation[],
  today: string,
) {
  const roomReservations = reservations.filter(
    (reservation) => reservation.room_id === roomId,
  );
  return (
    roomReservations.find((reservation) => isOccupiedOn(reservation, today)) ??
    roomReservations.find((reservation) =>
      isArrivalToday(reservation, today),
    ) ??
    roomReservations.find((reservation) => isDepartureToday(reservation, today))
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border bg-slate-50 p-2">
      <p className="text-[0.65rem] font-semibold uppercase tracking-wide text-muted-foreground">
        {label}
      </p>
      <p className="font-semibold">{value}</p>
    </div>
  );
}
