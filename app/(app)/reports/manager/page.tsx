/* eslint-disable @typescript-eslint/no-explicit-any */
import { fetchAllByIds } from "@/lib/supabase/fetch-all";
import Link from "next/link";
import { NoHotelState } from "@/components/no-hotel-state";
import { PrintButton } from "@/components/payments/print-button";
import { getCurrentHotel, requireUser } from "@/lib/auth";
import { addDays } from "@/lib/calendar/date-range";
import { hotelToday } from "@/lib/front-office/metrics";
import { getAppLanguage } from "@/lib/i18n";
import { formatMoneyCents } from "@/lib/invoices/money";
import { outOfOrderRoomIdsOn, type RoomBlock } from "@/lib/housekeeping/room-blocks";
import { resolveBusinessDate } from "@/lib/night-audit/business-date";
import type { NightAuditStats } from "@/lib/night-audit/plan";
import { buildForecast, summarizeForecast, summarizePeriod, type PeriodSummary } from "@/lib/reports/manager";
import { createClient } from "@/lib/supabase/server";

const copy = {
  tr: {
    eyebrow: "Yönetim",
    title: "Yönetici Raporu",
    subtitle: "Kapanan günlerin doluluk, ADR ve RevPAR değerleri ile önümüzdeki günlerin kesinleşmiş (on-the-books) tablosu.",
    from: "Başlangıç",
    to: "Bitiş",
    horizon: "Tahmin (gün)",
    apply: "Uygula",
    print: "Yazdır",
    history: "Gerçekleşen (gün sonu kapanışları)",
    historyHint: "Veriler gün sonu anlık görüntülerinden gelir; gün sonu yapılmayan günler listede yoktur.",
    noHistory: "Bu aralıkta kapanmış gün yok.",
    runAudit: "Gün sonu ekranı",
    forecast: "İleriye dönük (kesinleşmiş rezervasyonlar)",
    forecastHint: "Onaylı ve konaklayan rezervasyonlar; oda atanmamış olanlar da satılmış sayılır. Gelir, anlaşılan gecelik fiyatlardan gelir.",
    unpriced: "{n} konaklamanın fiyatı yok",
    totals: "Dönem toplamı",
    cols: { date: "Tarih", occupancy: "Doluluk", sold: "Satılan", sellable: "Satılabilir", revenue: "Oda geliri", adr: "ADR", revpar: "RevPAR", arrivals: "Giriş", departures: "Çıkış", noShows: "No-show", guests: "Kişi" },
    kpi: { occupancy: "Doluluk", adr: "ADR", revpar: "RevPAR", revenue: "Oda geliri", roomNights: "Satılan oda-gece", guestNights: "Kişi-gece" },
  },
  de: {
    eyebrow: "Management",
    title: "Managementbericht",
    subtitle: "Auslastung, ADR und RevPAR der abgeschlossenen Tage und der feste Buchungsstand (on the books) der kommenden Tage.",
    from: "Von",
    to: "Bis",
    horizon: "Vorschau (Tage)",
    apply: "Anwenden",
    print: "Drucken",
    history: "Ist (Tagesabschlüsse)",
    historyHint: "Die Werte stammen aus den Tagesabschluss-Snapshots; Tage ohne Abschluss fehlen.",
    noHistory: "Keine abgeschlossenen Tage in diesem Zeitraum.",
    runAudit: "Tagesabschluss",
    forecast: "Vorschau (feste Buchungen)",
    forecastHint: "Bestätigte Reservierungen und Gäste im Haus; auch ohne Zimmerzuweisung als verkauft gezählt. Umsatz aus den vereinbarten Nachtpreisen.",
    unpriced: "{n} Aufenthalte ohne Preis",
    totals: "Summe Zeitraum",
    cols: { date: "Datum", occupancy: "Auslastung", sold: "Verkauft", sellable: "Verkaufbar", revenue: "Logisumsatz", adr: "ADR", revpar: "RevPAR", arrivals: "Anreisen", departures: "Abreisen", noShows: "No-Shows", guests: "Gäste" },
    kpi: { occupancy: "Auslastung", adr: "ADR", revpar: "RevPAR", revenue: "Logisumsatz", roomNights: "Verkaufte Zimmernächte", guestNights: "Gästenächte" },
  },
  en: {
    eyebrow: "Management",
    title: "Manager Report",
    subtitle: "Occupancy, ADR and RevPAR of closed days and the on-the-books picture for the coming days.",
    from: "From",
    to: "To",
    horizon: "Forecast (days)",
    apply: "Apply",
    print: "Print",
    history: "Actuals (night audit closings)",
    historyHint: "Figures come from the night-audit snapshots; days without an audit are not listed.",
    noHistory: "No closed days in this range.",
    runAudit: "Night audit",
    forecast: "Forecast (on the books)",
    forecastHint: "Confirmed and in-house reservations; unassigned bookings count as sold. Revenue comes from the agreed night prices.",
    unpriced: "{n} stays without a price",
    totals: "Period total",
    cols: { date: "Date", occupancy: "Occupancy", sold: "Sold", sellable: "Sellable", revenue: "Room revenue", adr: "ADR", revpar: "RevPAR", arrivals: "Arrivals", departures: "Departures", noShows: "No-shows", guests: "Guests" },
    kpi: { occupancy: "Occupancy", adr: "ADR", revpar: "RevPAR", revenue: "Room revenue", roomNights: "Room nights sold", guestNights: "Guest nights" },
  },
};

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const HORIZONS = [7, 14, 30, 60] as const;

export default async function ManagerReportPage({ searchParams }: { searchParams?: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requireUser();
  const hotel = await getCurrentHotel(user.id);
  if (!hotel) return <NoHotelState />;
  const language = await getAppLanguage();
  const t = copy[language];
  const locale = language === "tr" ? "tr-TR" : language === "en" ? "en-GB" : "de-AT";
  const params = (await searchParams) ?? {};
  const supabase = await createClient();
  const db = supabase as any;

  const calendarToday = hotelToday(hotel.timezone);
  const { data: lastAudit } = await db
    .from("night_audits")
    .select("business_date")
    .eq("hotel_id", hotel.id)
    .eq("status", "completed")
    .order("business_date", { ascending: false })
    .limit(1)
    .maybeSingle();
  const businessDate = resolveBusinessDate(lastAudit?.business_date ?? null, calendarToday);

  const to = typeof params.to === "string" && ISO.test(params.to) ? params.to : addDays(businessDate, -1);
  const from = typeof params.from === "string" && ISO.test(params.from) ? params.from : addDays(to, -29);
  const horizonParam = Number(params.days);
  const horizon = (HORIZONS as readonly number[]).includes(horizonParam) ? horizonParam : 14;
  const forecastEnd = addDays(businessDate, horizon);

  const [auditsResult, roomsResult, reservationsResult, blocksResult] = await Promise.all([
    db
      .from("night_audits")
      .select("business_date, summary")
      .eq("hotel_id", hotel.id)
      .eq("status", "completed")
      .gte("business_date", from)
      .lte("business_date", to)
      .order("business_date", { ascending: true }),
    supabase.from("rooms").select("id, housekeeping_status, is_active").eq("hotel_id", hotel.id),
    supabase
      .from("reservations")
      .select("id, status, check_in, check_out, adults, children")
      .eq("hotel_id", hotel.id)
      .in("status", ["confirmed", "checked_in", "checked_out"])
      .lt("check_in", forecastEnd)
      .gte("check_out", businessDate)
      .limit(5000),
    db
      .from("room_blocks")
      .select("id, room_id, start_date, end_date, kind, reason, released_at")
      .eq("hotel_id", hotel.id)
      .is("released_at", null)
      .lt("start_date", forecastEnd)
      .gt("end_date", businessDate),
  ]);

  const history = ((auditsResult.data ?? []) as { business_date: string; summary: { stats?: NightAuditStats } | null }[])
    .filter((row) => row.summary?.stats)
    .map((row) => ({ date: row.business_date, stats: row.summary!.stats! }));
  const historySummary = summarizePeriod(history.map((row) => row.stats));

  const activeRooms = (roomsResult.data ?? []).filter((room: any) => room.is_active !== false);
  const sellableRooms = activeRooms.filter((room: any) => room.housekeeping_status !== "out_of_order").length;
  const reservations = (reservationsResult.data ?? []) as any[];
  const bookedIds = reservations.filter((r) => r.status !== "checked_out").map((r) => r.id);
  let nightPrices: any[] = [];
  if (bookedIds.length) {
    const { data } = await fetchAllByIds<any>(bookedIds, (ids, from, to) => db
      .from("reservation_night_prices")
      .select("reservation_id, stay_date, final_cents, currency")
      .eq("hotel_id", hotel.id)
      .in("reservation_id", ids)
      .gte("stay_date", businessDate)
      .lt("stay_date", forecastEnd)
      .order("id")
      .range(from, to));
    nightPrices = data.map((n: any) => ({ ...n, final_cents: Number(n.final_cents ?? 0) }));
  }
  // Date-ranged out-of-order blocks on rooms that are otherwise sellable.
  const sellableIds = new Set(activeRooms.filter((room: any) => room.housekeeping_status !== "out_of_order").map((room: any) => room.id));
  const roomBlocks = ((blocksResult.data ?? []) as RoomBlock[]).filter((b) => sellableIds.has(b.room_id));
  const blockedRoomsOn = (date: string) => outOfOrderRoomIdsOn(roomBlocks, date).size;
  const forecast = buildForecast({ start: businessDate, days: horizon, sellableRooms, currency: hotel.currency, reservations, nightPrices, blockedRoomsOn });
  const forecastSummary = summarizeForecast(forecast);

  const money = (cents: number) => formatMoneyCents(cents, hotel.currency, locale);
  const pct = (value: number) => `${value.toLocaleString(locale)} %`;
  const formatDate = (date: string) =>
    new Intl.DateTimeFormat(locale, { weekday: "short", day: "2-digit", month: "2-digit", timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`));

  return (
    <div className="space-y-4">
      <header className="rounded-2xl border bg-card p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.22em] text-blue-700">{t.eyebrow}</p>
            <h1 className="text-2xl font-semibold sm:text-3xl">{t.title}</h1>
            <p className="mt-1 max-w-3xl text-sm text-muted-foreground">{t.subtitle}</p>
          </div>
          <PrintButton label={t.print} />
        </div>
        <form className="mt-4 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-end print:hidden">
          <label className="grid gap-1 text-xs text-muted-foreground">
            {t.from}
            <input type="date" name="from" defaultValue={from} className="h-10 rounded-xl border px-3 text-sm text-foreground" />
          </label>
          <label className="grid gap-1 text-xs text-muted-foreground">
            {t.to}
            <input type="date" name="to" defaultValue={to} className="h-10 rounded-xl border px-3 text-sm text-foreground" />
          </label>
          <label className="grid gap-1 text-xs text-muted-foreground">
            {t.horizon}
            <select name="days" defaultValue={String(horizon)} className="h-10 rounded-xl border px-3 text-sm text-foreground">
              {HORIZONS.map((h) => (
                <option key={h} value={h}>
                  {h}
                </option>
              ))}
            </select>
          </label>
          <button className="h-10 self-end rounded-xl bg-primary px-4 text-sm text-primary-foreground">{t.apply}</button>
        </form>
      </header>

      <section className="rounded-2xl border bg-white p-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-semibold">{t.history}</h2>
          <Link href="/night-audit" className="text-sm text-blue-700 underline print:hidden">
            {t.runAudit}
          </Link>
        </div>
        <p className="mt-1 text-xs text-muted-foreground">{t.historyHint}</p>
        <Kpis summary={historySummary} t={t} money={money} pct={pct} />
        {!history.length ? <p className="mt-3 text-sm text-muted-foreground">{t.noHistory}</p> : null}
        {history.length ? (
          <Table
            t={t}
            rows={history.map((row) => ({
              key: row.date,
              date: formatDate(row.date),
              occupancy: pct(row.stats.occupancyPct),
              sold: row.stats.occupiedRooms,
              sellable: row.stats.sellableRooms,
              revenue: money(row.stats.roomRevenueCents),
              adr: money(row.stats.adrCents),
              revpar: money(row.stats.revparCents),
              arrivals: row.stats.arrivals,
              departures: row.stats.departures,
              noShows: row.stats.noShows,
              guests: row.stats.guestsInHouse,
            }))}
            total={{
              occupancy: pct(historySummary.occupancyPct),
              sold: historySummary.roomNights,
              sellable: historySummary.sellableNights,
              revenue: money(historySummary.roomRevenueCents),
              adr: money(historySummary.adrCents),
              revpar: money(historySummary.revparCents),
              arrivals: historySummary.arrivals,
              departures: historySummary.departures,
              noShows: historySummary.noShows,
              guests: historySummary.guestNights,
            }}
          />
        ) : null}
      </section>

      <section className="rounded-2xl border bg-white p-4">
        <h2 className="font-semibold">{t.forecast}</h2>
        <p className="mt-1 text-xs text-muted-foreground">{t.forecastHint}</p>
        <Kpis summary={forecastSummary} t={t} money={money} pct={pct} />
        <Table
          t={t}
          rows={forecast.map((row) => ({
            key: row.date,
            date: formatDate(row.date),
            occupancy: pct(row.occupancyPct),
            sold: row.roomsSold,
            sellable: row.sellableRooms,
            revenue: row.unpricedStays ? `${money(row.roomRevenueCents)} *` : money(row.roomRevenueCents),
            revenueTitle: row.unpricedStays ? t.unpriced.replace("{n}", String(row.unpricedStays)) : undefined,
            adr: money(row.adrCents),
            revpar: money(row.sellableRooms ? Math.round(row.roomRevenueCents / row.sellableRooms) : 0),
            arrivals: row.arrivals,
            departures: row.departures,
            noShows: "—",
            guests: row.guests,
          }))}
          total={{
            occupancy: pct(forecastSummary.occupancyPct),
            sold: forecastSummary.roomNights,
            sellable: forecastSummary.sellableNights,
            revenue: money(forecastSummary.roomRevenueCents),
            adr: money(forecastSummary.adrCents),
            revpar: money(forecastSummary.revparCents),
            arrivals: forecastSummary.arrivals,
            departures: forecastSummary.departures,
            noShows: "—",
            guests: forecastSummary.guestNights,
          }}
        />
      </section>
    </div>
  );
}

type Copy = (typeof copy)["tr"];
type Row = Record<"occupancy" | "sold" | "sellable" | "revenue" | "adr" | "revpar" | "arrivals" | "departures" | "noShows" | "guests", string | number>;

function Kpis({ summary, t, money, pct }: { summary: PeriodSummary; t: Copy; money: (c: number) => string; pct: (v: number) => string }) {
  const items: [string, string][] = [
    [t.kpi.occupancy, pct(summary.occupancyPct)],
    [t.kpi.adr, money(summary.adrCents)],
    [t.kpi.revpar, money(summary.revparCents)],
    [t.kpi.revenue, money(summary.roomRevenueCents)],
    [t.kpi.roomNights, String(summary.roomNights)],
    [t.kpi.guestNights, String(summary.guestNights)],
  ];
  return (
    <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
      {items.map(([label, value]) => (
        <div key={label} className="min-w-0 rounded-2xl border p-3">
          <p className="text-xs uppercase text-muted-foreground">{label}</p>
          <p className="break-words text-lg font-semibold tabular-nums">{value}</p>
        </div>
      ))}
    </div>
  );
}

function Table({ t, rows, total }: { t: Copy; rows: (Row & { key: string; date: string; revenueTitle?: string })[]; total: Row }) {
  const numeric = ["occupancy", "sold", "sellable", "revenue", "adr", "revpar", "arrivals", "departures", "noShows", "guests"] as const;
  return (
    <div className="mt-3 overflow-x-auto">
      <table className="w-full min-w-[760px] text-sm">
        <thead className="text-left text-xs uppercase text-muted-foreground">
          <tr>
            <th className="py-2 pr-3">{t.cols.date}</th>
            {numeric.map((key) => (
              <th key={key} className="py-2 pr-3 text-right">
                {t.cols[key]}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.key} className="border-t">
              <td className="py-2 pr-3 font-medium">{row.date}</td>
              {numeric.map((key) => (
                <td key={key} className="py-2 pr-3 text-right tabular-nums" title={key === "revenue" ? row.revenueTitle : undefined}>
                  {row[key]}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="border-t-2 font-semibold">
            <td className="py-2 pr-3">{t.totals}</td>
            {numeric.map((key) => (
              <td key={key} className="py-2 pr-3 text-right tabular-nums">
                {total[key]}
              </td>
            ))}
          </tr>
        </tfoot>
      </table>
    </div>
  );
}
