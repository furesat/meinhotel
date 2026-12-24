/* eslint-disable @typescript-eslint/no-explicit-any */
import { upsertRateCalendarRange } from "@/server/actions/rates";
import { getCurrentHotel, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formatMoneyCents } from "@/lib/invoices/money";
import { getAppLanguage } from "@/lib/i18n";
import { rateManagementStrings } from "@/lib/rates/management-i18n";
import { RatesHeader, type RateSearchParams } from "@/components/rates/rates-header";
import { hotelToday } from "@/lib/front-office/metrics";
import { formatHotelDate } from "@/lib/dates/format";
import { StartingPrices } from "@/components/rates/starting-prices";

export async function generateMetadata() {
  const language = await getAppLanguage();
  return { title: `${rateManagementStrings[language].calendar.title} | MeinHotel` };
}

const FIELD = "h-10 w-full rounded-xl border bg-white px-3 text-sm";

export default async function Page({ searchParams }: { searchParams: RateSearchParams }) {
  const params = await searchParams;
  const language = await getAppLanguage();
  const t = rateManagementStrings[language].calendar;
  const user = await requireUser();
  const hotel = await getCurrentHotel(user.id);
  const supabase: any = await createClient();
  const [rooms, plans, rates, categories] = hotel
    ? await Promise.all([
        supabase.from("room_types").select("*").eq("hotel_id", hotel.id).eq("active", true).order("name"),
        supabase.from("rate_plans").select("*").eq("hotel_id", hotel.id).eq("active", true).order("code"),
        supabase
          .from("rate_calendar")
          .select("*, room_types(name), rate_plans(code)")
          .eq("hotel_id", hotel.id)
          .gte("date", hotelToday(hotel.timezone))
          .order("date", { ascending: true })
          .limit(60),
        supabase.from("room_categories").select("id, name, code, base_price_cents").eq("hotel_id", hotel.id).order("name"),
      ])
    : [{ data: [] }, { data: [] }, { data: [] }, { data: [] }];
  const noRoomTypes = !(rooms.data ?? []).length;
  const noPlans = !(plans.data ?? []).length;
  return (
    <div className="space-y-6">
      <RatesHeader language={language} title={t.title} subtitle={t.subtitle} params={params} />
      {hotel && !rates.error && !(rates.data ?? []).length ? (
        <StartingPrices language={language} currency={hotel.currency} categories={categories.data ?? []} plans={plans.data ?? []} />
      ) : null}
      {noRoomTypes || noPlans ? (
        <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
          {noRoomTypes ? t.createRoomTypes : ""}
          {noPlans ? t.createPlan : ""}
        </p>
      ) : null}
      <form action={upsertRateCalendarRange} className="grid gap-3 rounded-xl border bg-white p-4 md:grid-cols-3 lg:grid-cols-4">
        <label className="text-sm">{t.roomType}
          <select name="room_type_id" required className={FIELD}>{(rooms.data ?? []).map((r: any) => <option key={r.id} value={r.id}>{r.name}</option>)}</select>
        </label>
        <label className="text-sm">{t.plan}
          <select name="rate_plan_id" required className={FIELD}>{(plans.data ?? []).map((p: any) => <option key={p.id} value={p.id}>{p.code} — {p.name}</option>)}</select>
        </label>
        <label className="text-sm">{t.start}<input name="start" type="date" required className={FIELD} /></label>
        <label className="text-sm">{t.end}<input name="end" type="date" required className={FIELD} /></label>
        <label className="text-sm">{t.nightlyPrice} ({hotel?.currency ?? "EUR"})<input name="base_price" type="number" step="0.01" min="0" required placeholder="160.00" className={FIELD} /></label>
        <label className="text-sm">{t.minStay}<input name="min_stay" type="number" min="0" placeholder="—" className={FIELD} /></label>
        <label className="text-sm">{t.maxStay}<input name="max_stay" type="number" min="0" placeholder="—" className={FIELD} /></label>
        <div className="flex flex-wrap items-end gap-3 pb-2 text-sm">
          <label className="flex items-center gap-1"><input type="checkbox" name="closed_to_arrival" value="true" /> {t.closedArrival}</label>
          <label className="flex items-center gap-1"><input type="checkbox" name="closed_to_departure" value="true" /> {t.closedDeparture}</label>
          <label className="flex items-center gap-1"><input type="checkbox" name="stop_sell" value="true" /> {t.stopSell}</label>
        </div>
        <button className="rounded-xl bg-blue-600 px-3 py-2 text-sm font-medium text-white md:col-span-3 lg:col-span-4">{t.saveRange}</button>
      </form>
      <div className="overflow-x-auto rounded-xl border bg-white">
        <table className="w-full min-w-[40rem] text-sm">
          <thead>
            <tr className="text-left text-xs uppercase tracking-wide text-gray-500">
              <th className="p-3">{t.date}</th><th>{t.roomType}</th><th>Plan</th><th>{t.price}</th><th>{t.minimumMaximum}</th><th>{t.restrictions}</th>
            </tr>
          </thead>
          <tbody>
            {(rates.data ?? []).map((r: any) => (
              <tr key={r.id} className="border-t">
                <td className="p-3 tabular-nums">{formatHotelDate(r.date, language)}</td>
                <td>{r.room_types?.name}</td>
                <td>{r.rate_plans?.code}</td>
                <td className="tabular-nums">{formatMoneyCents(r.base_price_cents, r.currency)}</td>
                <td className="tabular-nums">{r.min_stay ?? "—"} / {r.max_stay ?? "—"}</td>
                <td className="text-xs">
                  {[r.stop_sell ? t.salesClosed : null, r.closed_to_arrival ? "CTA" : null, r.closed_to_departure ? "CTD" : null].filter(Boolean).join(" · ")}
                </td>
              </tr>
            ))}
            {!(rates.data ?? []).length ? (
              <tr><td colSpan={6} className="p-4 text-sm text-gray-500">{t.empty}</td></tr>
            ) : null}
          </tbody>
        </table>
      </div>
    </div>
  );
}
