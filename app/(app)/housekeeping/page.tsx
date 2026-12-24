/* eslint-disable @typescript-eslint/no-explicit-any */
import Link from "next/link";
import { NoHotelState } from "@/components/no-hotel-state";
import { Card, CardContent } from "@/components/ui/card";
import { HousekeepingBoard } from "@/components/housekeeping/HousekeepingBoard";
import { RoomBlocksPanel } from "@/components/housekeeping/RoomBlocksPanel";
import { HousekeepingTasksPanel } from "@/components/housekeeping/HousekeepingTasksPanel";
import { hkTaskStrings } from "@/lib/housekeeping/assignments-i18n";
import { loadHkAssignments, loadHkMembers } from "@/server/housekeeping/tasks";
import { getCurrentMembership, requireUser } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/permissions";
import { roomBlockStrings } from "@/lib/housekeeping/room-blocks-i18n";
import type { RoomBlock } from "@/lib/housekeeping/room-blocks";
import { createClient } from "@/lib/supabase/server";
import { getAppLanguage, getTranslations } from "@/lib/i18n";
import { translateActionMessage } from "@/lib/messages/action-messages";
import { hotelToday } from "@/lib/front-office/metrics";
import { buildHkRooms, type HkReservationInput, type HkRoomInput } from "@/lib/housekeeping/room-state";
import type { HkLabels } from "@/lib/housekeeping/status";

export default async function HousekeepingPage({ searchParams }: { searchParams: Promise<{ error?: string; notice?: string }> }) {
  const user = await requireUser();
  const membership = await getCurrentMembership(user.id);
  const hotel = membership?.hotel ?? null;
  const { error, notice } = await searchParams;
  if (!hotel) return <NoHotelState />;
  const language = await getAppLanguage();
  const blockStrings = roomBlockStrings[language];
  const taskStrings = hkTaskStrings[language];
  const canAssign = hasPermission(membership?.role, "housekeeping.assign");
  const t = await getTranslations();
  const today = hotelToday(hotel.timezone);
  const supabase = await createClient();
  const [roomsResult, reservationsResult, blocksResult] = await Promise.all([
    supabase.from("rooms").select("id, number, floor, housekeeping_status, room_categories(id, name, code)", { count: "exact" }).eq("hotel_id", hotel.id).order("floor", { ascending: true, nullsFirst: false }).order("number"),
    supabase.from("reservations").select("room_id, status, check_in, check_out, guests(first_name, last_name)", { count: "exact" }).eq("hotel_id", hotel.id).in("status", ["confirmed", "checked_in"]).or(`check_out.gte.${today},status.eq.checked_in`).order("check_in").limit(2000),
    (supabase.from("room_blocks" as never) as any).select("id, room_id, start_date, end_date, kind, reason, released_at", { count: "exact" }).eq("hotel_id", hotel.id).is("released_at", null).gt("end_date", today).order("start_date").limit(500),
  ]);
  const blocksAvailable = !blocksResult.error && blocksResult.count === (blocksResult.data?.length ?? 0);
  const roomBlocks = (blocksAvailable ? blocksResult.data ?? [] : []) as RoomBlock[];
  const queryError = roomsResult.error ?? reservationsResult.error;
  const incomplete = roomsResult.count !== (roomsResult.data?.length ?? 0) || reservationsResult.count !== (reservationsResult.data?.length ?? 0);
  if (queryError || incomplete) {
    const message = language === "de" ? "Unvollständige Zimmer- oder Reservierungsdaten. Bitte erneut laden." : language === "tr" ? "Oda veya rezervasyon verileri eksik. Lütfen yeniden yükleyin." : "Incomplete room or reservation data. Please reload.";
    return <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{message}</p>;
  }
  const roomRows = (roomsResult.data ?? []) as HkRoomInput[];
  const reservationRows = (reservationsResult.data ?? []) as HkReservationInput[];
  const rooms = buildHkRooms(roomRows, reservationRows, today);
  const [assignments, members] = canAssign
    ? await Promise.all([loadHkAssignments(supabase, hotel.id, today), loadHkMembers(supabase, hotel.id)])
    : [{ available: true, rows: [] }, []];
  const floors = Array.from(new Set(roomRows.map((room) => room.floor).filter((floor): floor is string => Boolean(floor)))).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  const categories = roomRows.reduce<{ id: string; name: string }[]>((items, room) => {
    const category = room.room_categories;
    if (category?.id && !items.some((item) => item.id === category.id)) items.push({ id: category.id, name: category.name ?? category.code ?? category.id });
    return items;
  }, []);

  const labels: HkLabels = {
    statuses: t.housekeepingStatus,
    set: t.common.set,
    search: t.housekeeping.search,
    groupBy: t.housekeeping.groupBy,
    byStatus: t.housekeeping.byStatus,
    byFloor: t.housekeeping.byFloor,
    byCategory: t.housekeeping.byCategory,
    allFloors: t.housekeeping.allFloors,
    allCategories: t.housekeeping.allCategories,
    allStatuses: t.housekeeping.allStatuses,
    anyOccupancy: t.housekeeping.anyOccupancy,
    occVacant: t.housekeeping.occVacant,
    occOccupied: t.housekeeping.occOccupied,
    occArriving: t.housekeeping.occArriving,
    occDeparting: t.housekeeping.occDeparting,
    occOutOfOrder: t.housekeeping.occOutOfOrder,
    arrivalsToday: t.housekeeping.arrivalsToday,
    departuresToday: t.housekeeping.departuresToday,
    arrivalToday: t.housekeeping.arrivalToday,
    departureToday: t.housekeeping.departureToday,
    nextArrival: t.housekeeping.nextArrival,
    currentGuest: t.housekeeping.currentGuest,
    noInHouseGuest: t.housekeeping.noInHouseGuest,
    outOfOrderWarning: t.housekeeping.outOfOrderWarning,
    selected: t.housekeeping.selected,
    clearSelection: t.housekeeping.clearSelection,
    bulkConfirmOOO: t.housekeeping.bulkConfirmOOO,
    noMatch: t.housekeeping.noMatch,
    reset: t.housekeeping.reset,
  };

  return (
    <div className="space-y-4">
      <header>
        <p className="text-xs font-semibold uppercase tracking-[0.22em] text-blue-700">{t.housekeeping.eyebrow}</p>
        <h1 className="text-2xl font-bold sm:text-3xl">{t.housekeeping.title}</h1>
        <p className="text-muted-foreground">{t.housekeeping.subtitle}</p>
        <Link href="/housekeeping/my" className="mt-2 inline-flex h-10 items-center rounded-xl border px-4 text-sm font-medium">
          {taskStrings.myLink}
        </Link>
      </header>
      {error ? <p className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{translateActionMessage(error, language)}</p> : null}
      {notice ? <p className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700">{translateActionMessage(notice, language)}</p> : null}
      {!rooms.length ? (
        <Card><CardContent className="pt-6"><p className="text-sm text-muted-foreground">{t.housekeeping.noRooms} <Link className="underline" href="/rooms">{t.housekeeping.createRoomsFirst}</Link></p></CardContent></Card>
      ) : (
        <HousekeepingBoard rooms={rooms} labels={labels} floors={floors} categories={categories} />
      )}
      {canAssign && rooms.length ? (
        <HousekeepingTasksPanel rooms={rooms} assignments={assignments.rows} members={members} available={assignments.available} t={taskStrings} />
      ) : null}
      {roomRows.length ? (
        <RoomBlocksPanel
          blocks={roomBlocks}
          rooms={roomRows.map((room) => ({ id: room.id, number: room.number }))}
          today={today}
          canEdit={hasPermission(membership?.role, "room.update_housekeeping")}
          available={blocksAvailable}
          t={blockStrings}
        />
      ) : null}
    </div>
  );
}
