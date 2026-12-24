/* eslint-disable @typescript-eslint/no-explicit-any */
import { folioOperationsStrings } from "@/lib/reports/folio-operations-i18n";
import { fetchAllRows } from "@/lib/supabase/fetch-all";
import { getCurrentHotel, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formatMoneyCents } from "@/lib/invoices/money";
import { hotelToday } from "@/lib/front-office/metrics";
import { getAppLanguage } from "@/lib/i18n";
import { getReportStrings } from "@/lib/reports-i18n";
import { aggregateRevenue, REVENUE_UNASSIGNED_KEY, type RevenueInputRow } from "@/lib/reports/revenue";

export default async function RevenueReportPage({ searchParams }: { searchParams?: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requireUser();
  const hotel = await getCurrentHotel(user.id);
  if (!hotel) return null;
  const language = await getAppLanguage();
  const r = getReportStrings(language).revenue;
  const params = (await searchParams) ?? {};
  const today = hotelToday(hotel.timezone);
  const start = typeof params.start === "string" ? params.start : today;
  const end = typeof params.end === "string" ? params.end : today;

  const supabase = await createClient();
  const { data, error } = await fetchAllRows<any>((from, to) => (supabase.from("folio_entries" as never) as any)
    .select("amount_cents, tax_rate_percent, source, departments(name), revenue_codes(code, name)")
    .eq("hotel_id", hotel.id)
    .eq("entry_type", "charge")
    .gte("posting_date", start)
    .lte("posting_date", end)
    .order("id")
    .range(from, to));
  if (error) return <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{folioOperationsStrings[language].loadError}</p>;
  const rows: RevenueInputRow[] = data.map((row) => ({
    amount_cents: row.amount_cents,
    tax_rate_percent: row.tax_rate_percent,
    source: row.source,
    department: row.departments?.name ?? null,
    revenue_code: [row.revenue_codes?.code, row.revenue_codes?.name].filter(Boolean).join(" · ") || null,
  }));
  const report = aggregateRevenue(rows);
  const money = (cents: number) => formatMoneyCents(cents, hotel.currency);
  const sourceLabel = (s: string) => (r.source as Record<string, string>)[s] ?? s;
  const departmentLabel = (d: string) => (d === REVENUE_UNASSIGNED_KEY ? r.unassigned : d);

  return (
    <div className="space-y-4">
      <header className="rounded-2xl border bg-card p-5">
        <p className="text-xs font-semibold uppercase tracking-[0.22em] text-blue-700">{r.eyebrow}</p>
        <h1 className="text-3xl font-semibold">{r.title}</h1>
        <p className="mt-2 max-w-3xl text-sm text-muted-foreground">{r.subtitle}</p>
      </header>

      <form className="grid gap-2 rounded-2xl border bg-white p-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
        <label className="text-sm">
          <span className="mb-1 block text-muted-foreground">{r.from}</span>
          <input type="date" name="start" defaultValue={start} className="h-10 w-full rounded-xl border px-3" />
        </label>
        <label className="text-sm">
          <span className="mb-1 block text-muted-foreground">{r.to}</span>
          <input type="date" name="end" defaultValue={end} className="h-10 w-full rounded-xl border px-3" />
        </label>
        <button className="h-10 rounded-xl bg-primary px-5 text-sm font-medium text-primary-foreground">{r.filter}</button>
      </form>

      <section className="grid gap-3 sm:grid-cols-4">
        <Metric label={r.total} value={money(report.totalGrossCents)} strong />
        <Metric label={r.net} value={money(report.totalNetCents)} />
        <Metric label={r.tax} value={money(report.totalTaxCents)} />
        <Metric label={r.count} value={String(report.count)} />
      </section>

      {report.bySource.length > 0 && (
        <section className="rounded-2xl border bg-white p-4">
          <h2 className="mb-3 text-sm font-semibold text-muted-foreground">{r.bySource}</h2>
          <div className="flex flex-wrap gap-2">
            {report.bySource.map((s) => (
              <span key={s.source} className="rounded-xl border bg-slate-50 px-3 py-2 text-sm">
                <span className="font-medium">{sourceLabel(s.source)}</span>
                <span className="ml-2 tabular-nums">{money(s.grossCents)}</span>
                <span className="ml-1 text-xs text-muted-foreground">({s.count})</span>
              </span>
            ))}
          </div>
        </section>
      )}

      <section className="overflow-x-auto rounded-2xl border bg-white">
        <table className="w-full min-w-[640px] text-sm">
          <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="p-3">{r.department}</th>
              <th className="p-3">{r.revenueCode}</th>
              <th className="p-3 text-right">{r.count}</th>
              <th className="p-3 text-right">{r.net}</th>
              <th className="p-3 text-right">{r.tax}</th>
              <th className="p-3 text-right">{r.gross}</th>
            </tr>
          </thead>
          <tbody>
            {report.lines.map((line) => (
              <tr key={line.key} className="border-t">
                <td className="p-3 font-medium">{departmentLabel(line.department)}</td>
                <td className="p-3">{line.revenueCode || "—"}</td>
                <td className="p-3 text-right tabular-nums">{line.count}</td>
                <td className="p-3 text-right tabular-nums">{money(line.netCents)}</td>
                <td className="p-3 text-right tabular-nums">{money(line.taxCents)}</td>
                <td className="p-3 text-right font-semibold tabular-nums">{money(line.grossCents)}</td>
              </tr>
            ))}
            {report.lines.length === 0 && (
              <tr>
                <td colSpan={6} className="p-6 text-center text-muted-foreground">{r.noData}</td>
              </tr>
            )}
          </tbody>
        </table>
      </section>

      <p className="rounded-xl border border-blue-100 bg-blue-50 p-3 text-xs text-blue-800">{r.posHint}</p>
    </div>
  );
}

function Metric({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="rounded-2xl border bg-white p-4">
      <p className="text-xs uppercase text-muted-foreground">{label}</p>
      <p className={`${strong ? "text-2xl" : "text-lg"} font-semibold tabular-nums`}>{value}</p>
    </div>
  );
}
