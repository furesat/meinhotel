/* eslint-disable @typescript-eslint/no-explicit-any */
import { HotelDate } from "@/components/i18n/hotel-date";
import { getCurrentHotel, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getTranslations } from "@/lib/i18n";
import { hotelToday } from "@/lib/front-office/metrics";
import { buildAvailableRooms } from "@/lib/front-office/availability";
import { addDays } from "@/lib/calendar/date-range";
import Link from "next/link";
import {
  ArrowLeft,
  CheckCircle2,
  Circle,
  Clock,
  XCircle,
} from "@/components/ui/icons";
import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

type Params = {
  from?: string;
  to?: string;
  category?: string;
  floor?: string;
  hk?: string;
  forReservation?: string;
};

const hkBadge: Record<string, string> = {
  clean: "bg-emerald-50 text-emerald-700 border-emerald-200",
  inspected: "bg-blue-50 text-blue-700 border-blue-200",
  dirty: "bg-amber-50 text-amber-700 border-amber-200",
  out_of_order: "bg-slate-100 text-slate-500 border-slate-200",
};

function AvailBadge({
  avail,
  labels,
}: {
  avail: string;
  labels: {
    available: string;
    occupied: string;
    arriving: string;
    departing: string;
    outOfOrder: string;
  };
}) {
  if (avail === "available")
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700">
        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
        {labels.available}
      </span>
    );
  if (avail === "arriving")
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-blue-200 bg-blue-50 px-2.5 py-1 text-xs font-semibold text-blue-700">
        <Clock className="h-3.5 w-3.5" aria-hidden="true" />
        {labels.arriving}
      </span>
    );
  if (avail === "departing")
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-700">
        <Clock className="h-3.5 w-3.5" aria-hidden="true" />
        {labels.departing}
      </span>
    );
  if (avail === "out_of_order")
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-500">
        <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
        {labels.outOfOrder}
      </span>
    );
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-red-200 bg-red-50 px-2.5 py-1 text-xs font-semibold text-red-700">
      <Circle className="h-3.5 w-3.5" aria-hidden="true" />
      {labels.occupied}
    </span>
  );
}

export default async function AvailableRoomsPage({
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

  const today = hotelToday(hotel.timezone);
  const from = params.from ?? today;
  const to = params.to ?? addDays(today, 1);

  const supabase = await createClient();
  const [roomsResult, reservationsResult] = await Promise.all([
    (supabase.from("rooms") as any)
      .select(
        "id, number, floor, housekeeping_status, category_id, room_categories(name, code)",
      )
      .eq("hotel_id", hotel.id)
      .order("number"),
    supabase
      .from("reservations")
      .select("id, room_id, status, check_in, check_out")
      .eq("hotel_id", hotel.id)
      .in("status", ["confirmed", "checked_in"])
      .lt("check_in", to)
      .gt("check_out", from),
  ]);

  const queryError = roomsResult.error ?? reservationsResult.error;
  const allRooms = (roomsResult.data ?? []) as any[];
  const reservations = (reservationsResult.data ?? []) as any[];

  const entries = buildAvailableRooms(allRooms, reservations, from, to, today);

  // Extract filter options
  const categories = Array.from(
    new Map(
      allRooms
        .filter((r: any) => r.room_categories)
        .map((r: any) => [r.category_id, r.room_categories.name as string]),
    ).entries(),
  );
  const floors = Array.from(
    new Set(allRooms.map((r: any) => r.floor as string | null).filter(Boolean)),
  ).sort();

  // Apply filters
  const filtered = entries.filter((e) => {
    if (params.category && e.category_id !== params.category) return false;
    if (params.floor && e.floor !== params.floor) return false;
    if (params.hk && params.hk !== "all" && e.housekeeping_status !== params.hk)
      return false;
    return true;
  });

  const availableCount = filtered.filter(
    (e) => e.availability === "available",
  ).length;

  return (
    <div className="space-y-5">
      <header className="flex items-start gap-4">
        <Link
          href="/reservations"
          className="mt-1 inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-sm font-medium text-muted-foreground transition hover:bg-muted"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          {t.availableRooms.back}
        </Link>
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.22em] text-blue-700">
            {t.availableRooms.eyebrow}
          </p>
          <h1 className="text-2xl font-bold sm:text-3xl">
            {t.availableRooms.title}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {t.availableRooms.subtitle}
          </p>
        </div>
      </header>

      {queryError ? (
        <p className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          {t.availableRooms.loadError(queryError.message)}
        </p>
      ) : null}

      {/* Filter bar */}
      <form
        method="GET"
        className="flex flex-wrap items-end gap-3 rounded-xl border bg-slate-50 p-4"
      >
        <div className="space-y-1">
          <label className="block text-xs font-medium text-muted-foreground">
            {t.availableRooms.from}
          </label>
          <input
            type="date"
            name="from"
            defaultValue={from}
            className="rounded-lg border bg-white px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
        </div>
        <div className="space-y-1">
          <label className="block text-xs font-medium text-muted-foreground">
            {t.availableRooms.to}
          </label>
          <input
            type="date"
            name="to"
            defaultValue={to}
            className="rounded-lg border bg-white px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
        </div>
        {categories.length > 0 ? (
          <div className="space-y-1">
            <label className="block text-xs font-medium text-muted-foreground">
              {t.availableRooms.category}
            </label>
            <select
              name="category"
              defaultValue={params.category ?? ""}
              className="rounded-lg border bg-white px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              <option value="">{t.availableRooms.all}</option>
              {categories.map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          </div>
        ) : null}
        {floors.length > 0 ? (
          <div className="space-y-1">
            <label className="block text-xs font-medium text-muted-foreground">
              {t.availableRooms.floor}
            </label>
            <select
              name="floor"
              defaultValue={params.floor ?? ""}
              className="rounded-lg border bg-white px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              <option value="">{t.availableRooms.all}</option>
              {floors.map((f) => (
                <option key={f} value={f!}>
                  {f}
                </option>
              ))}
            </select>
          </div>
        ) : null}
        {params.forReservation ? (
          <input
            type="hidden"
            name="forReservation"
            value={params.forReservation}
          />
        ) : null}
        <button
          type="submit"
          className="self-end rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-blue-700"
        >
          {t.availableRooms.apply}
        </button>
      </form>

      {/* Summary */}
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <CheckCircle2 className="h-4 w-4 text-emerald-700" aria-hidden="true" />
        <span>
          <strong className="text-foreground">{availableCount}</strong>{" "}
          {t.availableRooms.available.toLowerCase()} / {filtered.length}
        </span>
        <span className="mx-1 text-muted-foreground" aria-hidden="true">·</span>
        <span>
          <HotelDate value={from} to={to} />
        </span>
      </div>

      {/* Room grid */}
      {filtered.length === 0 ? (
        <p className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">
          {allRooms.length === 0
            ? t.availableRooms.noRooms
            : t.availableRooms.noMatch}
        </p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {filtered.map((room) => (
            <div
              key={room.id}
              className={`rounded-xl border bg-white p-4 shadow-sm transition ${
                room.availability === "available"
                  ? "border-emerald-200 hover:border-emerald-300"
                  : room.availability === "out_of_order"
                    ? "border-slate-200 opacity-60"
                    : "border-slate-200"
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-2xl font-bold tabular-nums text-slate-900">
                    {room.number}
                  </p>
                  {room.category_name ? (
                    <p className="text-xs text-muted-foreground">
                      {room.category_name}
                      {room.category_code ? ` · ${room.category_code}` : ""}
                    </p>
                  ) : null}
                  {room.floor ? (
                    <p className="text-xs text-muted-foreground">
                      {t.availableRooms.floor} {room.floor}
                    </p>
                  ) : null}
                </div>
                <div className="flex flex-col items-end gap-1.5">
                  <AvailBadge
                    avail={room.availability}
                    labels={t.availableRooms}
                  />
                  <span
                    className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${hkBadge[room.housekeeping_status] ?? "bg-slate-50 text-slate-600 border-slate-200"}`}
                  >
                    {
                      t.housekeepingStatus[
                        room.housekeeping_status as keyof typeof t.housekeepingStatus
                      ]
                    }
                  </span>
                </div>
              </div>

              {params.forReservation && room.availability === "available" ? (
                <form
                  action="/api/assign-room"
                  method="POST"
                  className="mt-3 border-t pt-3"
                >
                  <input
                    type="hidden"
                    name="reservation_id"
                    value={params.forReservation}
                  />
                  <input type="hidden" name="room_id" value={room.id} />
                  <Link
                    href={`/reservations?selected=${params.forReservation}`}
                    className="block rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-center text-xs font-semibold text-emerald-700 transition hover:bg-emerald-100"
                  >
                    {t.availableRooms.selectRoom}
                  </Link>
                </form>
              ) : null}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
