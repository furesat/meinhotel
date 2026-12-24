/* eslint-disable @typescript-eslint/no-explicit-any */
import { fetchAllRows } from "@/lib/supabase/fetch-all";
import { getCurrentHotel, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getAppLanguage, getDictionary } from "@/lib/i18n";
import { formatHotelDate } from "@/lib/dates/format";
import { hotelToday } from "@/lib/front-office/metrics";
import { buildTypeAvailabilityMatrix } from "@/lib/front-office/availability";
import Link from "next/link";
import { ArrowLeft } from "@/components/ui/icons";
import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

function cellStyle(available: number, total: number): string {
  if (total === 0) return "bg-slate-50 text-slate-400";
  if (available === 0) return "bg-red-50 text-red-700 font-semibold";
  if (available <= 2) return "bg-amber-50 text-amber-700 font-semibold";
  return "bg-emerald-50 text-emerald-700 font-semibold";
}

function dayLabel(date: string, language: string): { short: string; isWeekend: boolean } {
  const d = new Date(`${date}T00:00:00Z`);
  const weekday = d.toLocaleDateString(language, { weekday: "short", timeZone: "UTC" });
  const short = `${weekday} ${formatHotelDate(date, language).replace(/[. ]?\d{4}$/, language === "en" ? "" : ".")}`;
  const dow = d.getUTCDay();
  return { short, isWeekend: dow === 0 || dow === 6 };
}

export default async function TypeAvailabilityPage() {
  const user = await requireUser();
  const hotel = await getCurrentHotel(user.id);
  const language = await getAppLanguage();
  const t = getDictionary(language);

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
  const supabase = await createClient();

  const [categoriesResult, roomsResult, reservationsResult] = await Promise.all(
    [
      (supabase.from("room_categories") as any)
        .select("id, name, code")
        .eq("hotel_id", hotel.id)
        .order("code"),
      (supabase.from("rooms") as any)
        .select("id, category_id, housekeeping_status")
        .eq("hotel_id", hotel.id),
      fetchAllRows<any>((from, to) => supabase
        .from("reservations")
        .select("room_id, status, check_in, check_out")
        .eq("hotel_id", hotel.id)
        .in("status", ["confirmed", "checked_in"])
        .order("id")
        .range(from, to)),
    ],
  );

  const queryError =
    categoriesResult.error ?? roomsResult.error ?? reservationsResult.error;
  const categories = (categoriesResult.data ?? []) as {
    id: string;
    name: string;
    code: string | null;
  }[];
  const rooms = (roomsResult.data ?? []) as {
    id: string;
    category_id: string | null;
    housekeeping_status: string;
  }[];
  const reservations = (reservationsResult.data ?? []) as {
    room_id: string | null;
    status: string;
    check_in: string;
    check_out: string;
  }[];

  const matrix = buildTypeAvailabilityMatrix(
    rooms as any,
    categories,
    reservations,
    today,
    7,
  );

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
            {t.typeAvailability.eyebrow}
          </p>
          <h1 className="text-2xl font-bold sm:text-3xl">
            {t.typeAvailability.title}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {t.typeAvailability.subtitle}
          </p>
        </div>
      </header>

      {queryError ? (
        <p className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          {t.typeAvailability.loadError(queryError.message)}
        </p>
      ) : null}

      {categories.length === 0 ? (
        <p className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">
          {t.typeAvailability.noCategories}
        </p>
      ) : (
        <>
          {/* Matrix table */}
          <div className="overflow-x-auto rounded-xl border shadow-sm">
            <table className="w-full min-w-max border-collapse text-sm">
              <thead>
                <tr className="border-b bg-slate-50">
                  <th className="sticky left-0 z-10 border-r bg-slate-50 px-4 py-3 text-left font-semibold text-slate-700 min-w-[140px]">
                    {t.typeAvailability.category}
                  </th>
                  <th className="border-r px-3 py-3 text-center font-semibold text-slate-500 min-w-[48px]">
                    {t.typeAvailability.total}
                  </th>
                  {matrix[0]?.days.map(({ date }) => {
                    const { short, isWeekend } = dayLabel(date, language);
                    return (
                      <th
                        key={date}
                        className={`px-3 py-3 text-center font-semibold min-w-[80px] ${
                          date === today
                            ? "bg-blue-50 text-blue-700"
                            : isWeekend
                              ? "text-slate-500"
                              : "text-slate-700"
                        }`}
                      >
                        <span className="block text-[11px] font-normal text-muted-foreground">
                          {short}
                        </span>
                        {date === today ? (
                          <span className="mt-0.5 block text-[10px] font-bold uppercase tracking-wide text-blue-600">
                            {t.common.today}
                          </span>
                        ) : null}
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {matrix.map((row, rowIndex) => (
                  <tr
                    key={row.category_id}
                    className={
                      rowIndex % 2 === 0 ? "bg-white" : "bg-slate-50/50"
                    }
                  >
                    <td className="sticky left-0 z-10 border-r border-b bg-inherit px-4 py-3 font-medium text-slate-900">
                      <span>{row.category_name}</span>
                      {row.category_code ? (
                        <span className="ml-1.5 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-500">
                          {row.category_code}
                        </span>
                      ) : null}
                    </td>
                    <td className="border-r border-b px-3 py-3 text-center text-slate-500 tabular-nums">
                      {row.days[0]?.total ?? 0}
                    </td>
                    {row.days.map(({ date, available, total }) => (
                      <td
                        key={date}
                        className={`border-b px-2 py-2 text-center tabular-nums ${cellStyle(available, total)} ${date === today ? "border-l-2 border-l-blue-300" : ""}`}
                      >
                        {total === 0 ? (
                          <span className="text-slate-400">—</span>
                        ) : available === 0 ? (
                          <span title={t.typeAvailability.soldOut}>
                            {t.typeAvailability.soldOut}
                          </span>
                        ) : available <= 2 ? (
                          <span title={t.typeAvailability.lastRooms(available)}>
                            {t.typeAvailability.lastRooms(available)}
                          </span>
                        ) : (
                          <span>
                            {t.typeAvailability.available(available, total)}
                          </span>
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Legend */}
          <div className="flex flex-wrap items-center gap-4 rounded-xl border bg-slate-50 px-4 py-3">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              {t.reservations.legend.title}
            </span>
            <div className="flex items-center gap-1.5">
              <span className="h-3 w-3 rounded-sm bg-emerald-50 border border-emerald-200" />
              <span className="text-xs text-slate-600">
                {t.typeAvailability.legend.available}
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="h-3 w-3 rounded-sm bg-amber-50 border border-amber-200" />
              <span className="text-xs text-slate-600">
                {t.typeAvailability.legend.limited}
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="h-3 w-3 rounded-sm bg-red-50 border border-red-200" />
              <span className="text-xs text-slate-600">
                {t.typeAvailability.legend.soldOut}
              </span>
            </div>
          </div>

          {/* Quick link to available rooms */}
          <div className="rounded-xl border bg-blue-50/60 px-4 py-3">
            <p className="text-sm text-blue-700">
              <Link
                href="/rooms/available"
                className="font-semibold underline underline-offset-2 hover:no-underline"
              >
                {t.availableRooms.title}
              </Link>{" "}
              — {t.availableRooms.subtitle}
            </p>
          </div>
        </>
      )}
    </div>
  );
}
