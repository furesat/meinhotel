/* eslint-disable @typescript-eslint/no-explicit-any */
import { upsertRateCalendarRange } from "@/server/actions/rates";
import { getCurrentHotel, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formatMoneyCents } from "@/lib/invoices/money";

export const metadata = { title: "Fiyat Takvimi | MeinHotel" };

const FIELD = "h-10 w-full rounded-xl border bg-white px-3 text-sm";

export default async function Page() {
  const user = await requireUser();
  const hotel = await getCurrentHotel(user.id);
  const supabase: any = await createClient();
  const [rooms, plans, rates] = hotel
    ? await Promise.all([
        supabase.from("room_types").select("*").eq("hotel_id", hotel.id).eq("active", true).order("name"),
        supabase.from("rate_plans").select("*").eq("hotel_id", hotel.id).eq("active", true).order("code"),
        supabase
          .from("rate_calendar")
          .select("*, room_types(name), rate_plans(code)")
          .eq("hotel_id", hotel.id)
          .gte("date", new Date().toISOString().slice(0, 10))
          .order("date", { ascending: true })
          .limit(60),
      ])
    : [{ data: [] }, { data: [] }, { data: [] }];
  const noRoomTypes = !(rooms.data ?? []).length;
  const noPlans = !(plans.data ?? []).length;
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">Fiyat Takvimi</h1>
        <p className="text-sm text-gray-600">
          Sezon / dönem fiyatları: tarih aralığına oda tipi × plan bazında gecelik fiyat ve satış kısıtlamaları gir.
          Google Hotel müsaitlik/fiyat yayını bu satırlardan beslenir.
        </p>
      </div>
      {noRoomTypes || noPlans ? (
        <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
          {noRoomTypes ? "Önce Fiyat Planları sayfasındaki “Oda kategorilerini eşitle” ile oda tiplerini oluştur. " : ""}
          {noPlans ? "Fiyat Planları sayfasından en az bir plan (ör. BAR) oluştur." : ""}
        </p>
      ) : null}
      <form action={upsertRateCalendarRange} className="grid gap-3 rounded-xl border bg-white p-4 md:grid-cols-3 lg:grid-cols-4">
        <label className="text-sm">Oda tipi
          <select name="room_type_id" required className={FIELD}>{(rooms.data ?? []).map((r: any) => <option key={r.id} value={r.id}>{r.name}</option>)}</select>
        </label>
        <label className="text-sm">Plan
          <select name="rate_plan_id" required className={FIELD}>{(plans.data ?? []).map((p: any) => <option key={p.id} value={p.id}>{p.code} — {p.name}</option>)}</select>
        </label>
        <label className="text-sm">Başlangıç<input name="start" type="date" required className={FIELD} /></label>
        <label className="text-sm">Bitiş (dahil)<input name="end" type="date" required className={FIELD} /></label>
        <label className="text-sm">Gecelik fiyat ({hotel?.currency ?? "EUR"})<input name="base_price" type="number" step="0.01" min="0" required placeholder="160.00" className={FIELD} /></label>
        <label className="text-sm">Min. konaklama (gece)<input name="min_stay" type="number" min="0" placeholder="—" className={FIELD} /></label>
        <label className="text-sm">Maks. konaklama (gece)<input name="max_stay" type="number" min="0" placeholder="—" className={FIELD} /></label>
        <div className="flex flex-wrap items-end gap-3 pb-2 text-sm">
          <label className="flex items-center gap-1"><input type="checkbox" name="closed_to_arrival" value="true" /> Girişe kapalı</label>
          <label className="flex items-center gap-1"><input type="checkbox" name="closed_to_departure" value="true" /> Çıkışa kapalı</label>
          <label className="flex items-center gap-1"><input type="checkbox" name="stop_sell" value="true" /> Satışa kapat</label>
        </div>
        <button className="rounded-xl bg-blue-600 px-3 py-2 text-sm font-medium text-white md:col-span-3 lg:col-span-4">Dönemi kaydet</button>
      </form>
      <div className="overflow-x-auto rounded-xl border bg-white">
        <table className="w-full min-w-[40rem] text-sm">
          <thead>
            <tr className="text-left text-xs uppercase tracking-wide text-gray-500">
              <th className="p-3">Tarih</th><th>Oda tipi</th><th>Plan</th><th>Fiyat</th><th>Min/Maks</th><th>Kısıt</th>
            </tr>
          </thead>
          <tbody>
            {(rates.data ?? []).map((r: any) => (
              <tr key={r.id} className="border-t">
                <td className="p-3 tabular-nums">{r.date}</td>
                <td>{r.room_types?.name}</td>
                <td>{r.rate_plans?.code}</td>
                <td className="tabular-nums">{formatMoneyCents(r.base_price_cents, r.currency)}</td>
                <td className="tabular-nums">{r.min_stay ?? "—"} / {r.max_stay ?? "—"}</td>
                <td className="text-xs">
                  {[r.stop_sell ? "Satış kapalı" : null, r.closed_to_arrival ? "CTA" : null, r.closed_to_departure ? "CTD" : null].filter(Boolean).join(" · ")}
                </td>
              </tr>
            ))}
            {!(rates.data ?? []).length ? (
              <tr><td colSpan={6} className="p-4 text-sm text-gray-500">Bugünden ileriye kayıtlı fiyat yok.</td></tr>
            ) : null}
          </tbody>
        </table>
      </div>
    </div>
  );
}
