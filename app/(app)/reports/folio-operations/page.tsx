/* eslint-disable @typescript-eslint/no-explicit-any */
import { getCurrentHotel, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formatMoneyCents } from "@/lib/invoices/money";
import { hotelToday } from "@/lib/front-office/metrics";
import { getAppLanguage } from "@/lib/i18n";
import { HotelDate } from "@/components/i18n/hotel-date";
import { LIST_LIMIT, ListLimitNote } from "@/components/system/list-limit";
import { folioOperationsStrings, type FolioEntryType } from "@/lib/reports/folio-operations-i18n";
import { folioEntryText } from "@/lib/payments/folio-text";
import { fetchAllRows } from "@/lib/supabase/fetch-all";

const field = "h-10 w-full rounded-xl border bg-white px-3 text-sm";
const isoDate = /^\d{4}-\d{2}-\d{2}$/;

export default async function FolioOperationsPage({ searchParams }: { searchParams?: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requireUser();
  const hotel = await getCurrentHotel(user.id);
  if (!hotel) return null;
  const language = await getAppLanguage();
  const s = folioOperationsStrings[language];
  const raw = (await searchParams) ?? {};
  const param = (key: string) => (typeof raw[key] === "string" ? (raw[key] as string) : "");
  const today = hotelToday(hotel.timezone);
  const start = isoDate.test(param("start")) ? param("start") : today;
  const end = isoDate.test(param("end")) ? param("end") : today;
  const type = param("posting_type") in s.types ? (param("posting_type") as FolioEntryType) : "";

  const supabase = await createClient();
  const [departmentsResult, agenciesResult, entriesResult] = await Promise.all([
    supabase.from("departments").select("id, name").eq("hotel_id", hotel.id).order("name"),
    supabase.from("agencies").select("id, name").eq("hotel_id", hotel.id).order("name"),
    fetchAllRows<any>((from, to) => {
      const query = (supabase.from("folio_entries" as never) as any)
        .select("id, entry_type, description, amount_cents, posting_date, department_id, departments(name), revenue_codes(code, name), reservations!folio_entries_reservation_id_fkey(agency_id, guests(first_name, last_name, company_name, nationality))")
        .eq("hotel_id", hotel.id)
        .gte("posting_date", start)
        .lte("posting_date", end);
      return (type ? query.eq("entry_type", type) : query).order("posting_date", { ascending: false }).order("id").range(from, to);
    }),
  ]);
  const departments = (departmentsResult.data ?? []) as { id: string; name: string }[];
  const agencies = (agenciesResult.data ?? []) as { id: string; name: string }[];
  const department = departments.some((d) => d.id === param("department")) ? param("department") : "";
  const agency = agencies.some((a) => a.id === param("agency")) ? param("agency") : "";
  const agencyName = new Map(agencies.map((a) => [a.id, a.name]));
  const rows = entriesResult.data.filter((r) => (!department || r.department_id === department) && (!agency || r.reservations?.agency_id === agency));

  const sum = (types: FolioEntryType[]) => rows.filter((r) => types.includes(r.entry_type)).reduce((total, r) => total + Math.abs(r.amount_cents), 0);
  const charges = rows.filter((r) => ["charge", "transfer", "split"].includes(r.entry_type)).reduce((total, r) => total + r.amount_cents, 0);
  const discounts = sum(["discount"]);
  const money = (cents: number) => formatMoneyCents(cents, hotel.currency, language);
  const guestName = (guest: any) => [guest?.first_name, guest?.last_name].filter(Boolean).join(" ") || guest?.company_name || "—";

  return (
    <div className="space-y-4">
      <header className="rounded-2xl border bg-card p-5">
        <p className="text-xs font-semibold uppercase tracking-[0.22em] text-blue-700">{s.eyebrow}</p>
        <h1 className="text-2xl font-semibold sm:text-3xl">{s.title}</h1>
        <p className="mt-2 max-w-3xl text-sm text-muted-foreground">{s.subtitle}</p>
      </header>

      <form className="grid gap-3 rounded-2xl border bg-white p-4 sm:grid-cols-2 lg:grid-cols-6 lg:items-end">
        <label className="grid gap-1 text-sm"><span className="text-muted-foreground">{s.from}</span><input type="date" name="start" defaultValue={start} className={field} /></label>
        <label className="grid gap-1 text-sm"><span className="text-muted-foreground">{s.to}</span><input type="date" name="end" defaultValue={end} className={field} /></label>
        <label className="grid gap-1 text-sm"><span className="text-muted-foreground">{s.type}</span>
          <select name="posting_type" defaultValue={type} className={field}><option value="">{s.all}</option>{Object.entries(s.types).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>
        </label>
        <label className="grid gap-1 text-sm"><span className="text-muted-foreground">{s.department}</span>
          <select name="department" defaultValue={department} className={field}><option value="">{s.all}</option>{departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select>
        </label>
        <label className="grid gap-1 text-sm"><span className="text-muted-foreground">{s.agency}</span>
          <select name="agency" defaultValue={agency} className={field}><option value="">{s.all}</option>{agencies.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select>
        </label>
        <button className="h-10 rounded-xl bg-primary px-5 text-sm font-medium text-primary-foreground">{s.apply}</button>
      </form>

      {entriesResult.error ? (
        <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{s.loadError}</p>
      ) : (
        <>
          <section className="grid gap-3 sm:grid-cols-3">
            <Metric label={s.charges} value={money(charges)} />
            <Metric label={s.discounts} value={money(discounts)} />
            <Metric label={s.net} value={money(charges - discounts)} strong />
          </section>
          <section className="rounded-2xl border bg-white">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[820px] text-sm">
                <thead>
                  <tr className="border-b text-left text-xs uppercase tracking-wide text-muted-foreground">
                    {[s.date, s.type, s.description, s.guest, s.department, s.revenueCode, s.agency].map((label) => <th key={label} className="p-3">{label}</th>)}
                    <th className="p-3 text-right">{s.amount}</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.slice(0, LIST_LIMIT).map((r) => (
                    <tr key={r.id} className="border-b last:border-0">
                      <td className="whitespace-nowrap p-3 tabular-nums"><HotelDate value={r.posting_date} /></td>
                      <td className="p-3">{s.types[r.entry_type as FolioEntryType] ?? r.entry_type}</td>
                      <td className="p-3">{folioEntryText(r.description, language)}</td>
                      <td className="p-3">{guestName(r.reservations?.guests)}</td>
                      <td className="p-3">{r.departments?.name ?? "—"}</td>
                      <td className="p-3">{r.revenue_codes?.name ?? r.revenue_codes?.code ?? "—"}</td>
                      <td className="p-3">{agencyName.get(r.reservations?.agency_id) ?? "—"}</td>
                      <td className="whitespace-nowrap p-3 text-right font-semibold tabular-nums">{money(r.amount_cents)}</td>
                    </tr>
                  ))}
                  {!rows.length ? <tr><td colSpan={8} className="p-6 text-center text-muted-foreground">{s.empty}</td></tr> : null}
                </tbody>
              </table>
            </div>
            <ListLimitNote total={rows.length} search={false} />
          </section>
        </>
      )}
    </div>
  );
}

function Metric({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="rounded-2xl border bg-white p-4">
      <p className="text-xs uppercase text-muted-foreground">{label}</p>
      <p className={`${strong ? "text-xl" : "text-lg"} font-semibold tabular-nums`}>{value}</p>
    </div>
  );
}
