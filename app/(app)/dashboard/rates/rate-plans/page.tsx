/* eslint-disable @typescript-eslint/no-explicit-any */
import { createRatePlan, updateRatePlan, syncRoomTypesFromCategories } from "@/server/actions/rates";
import { getCurrentHotel, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getAppLanguage } from "@/lib/i18n";
import { rateManagementStrings } from "@/lib/rates/management-i18n";
import { RatesHeader, type RateSearchParams } from "@/components/rates/rates-header";

export async function generateMetadata() {
  const language = await getAppLanguage();
  return { title: `${rateManagementStrings[language].plans.title} | MeinHotel` };
}

const FIELD = "h-10 w-full rounded-xl border bg-white px-3 text-sm";
const MEALS = ["RO", "BB", "HB", "FB", "AI"] as const;

export default async function Page({ searchParams }: { searchParams: RateSearchParams }) {
  const params = await searchParams;
  const language = await getAppLanguage();
  const t = rateManagementStrings[language].plans;
  const user = await requireUser();
  const hotel = await getCurrentHotel(user.id);
  const supabase: any = await createClient();
  const [plans, boards, rateTypes, categories, agencies] = hotel
    ? await Promise.all([
        supabase.from("rate_plans").select("*").eq("hotel_id", hotel.id).order("code"),
        supabase.from("board_types").select("id, code, name").eq("hotel_id", hotel.id).eq("is_active", true).order("code"),
        supabase.from("rate_types").select("id, code, name").eq("hotel_id", hotel.id).eq("is_active", true).order("code"),
        supabase.from("room_categories").select("id, name, room_type_id").eq("hotel_id", hotel.id).order("name"),
        supabase.from("agencies").select("id, code, name").eq("hotel_id", hotel.id).eq("is_active", true).order("code"),
      ])
    : [{ data: [] }, { data: [] }, { data: [] }, { data: [] }, { data: [] }];
  const unlinkedCategories = ((categories.data ?? []) as any[]).filter((c) => !c.room_type_id);
  const defName = (rows: any[], id: string | null) => {
    const row = (rows ?? []).find((x: any) => x.id === id);
    return row ? [row.code, row.name].filter(Boolean).join(" · ") : "—";
  };
  return (
    <div className="space-y-6">
      <RatesHeader language={language} title={t.title} subtitle={t.subtitle} params={params}>
        <form action={syncRoomTypesFromCategories}>
          <button className="rounded-xl border bg-white px-3 py-2 text-sm font-medium hover:bg-slate-50">
            {t.sync(unlinkedCategories.length)}
          </button>
        </form>
      </RatesHeader>

      <form action={createRatePlan} className="grid gap-3 rounded-xl border bg-white p-4 md:grid-cols-3 lg:grid-cols-4">
        <label className="text-sm">{t.name}<input name="name" required placeholder="Best Available Rate" className={FIELD} /></label>
        <label className="text-sm">{t.code}<input name="code" required placeholder="BAR" className={FIELD} /></label>
        <label className="text-sm">{t.mealCodeGoogle}
          <select name="meal_plan" className={FIELD}>{MEALS.map((m) => <option key={m} value={m}>{t.mealLabels[m]}</option>)}</select>
        </label>
        <label className="text-sm">{t.boardType}
          <select name="board_type_id" className={FIELD}><option value="">—</option>{(boards.data ?? []).map((b: any) => <option key={b.id} value={b.id}>{[b.code, b.name].filter(Boolean).join(" · ")}</option>)}</select>
        </label>
        <label className="text-sm">{t.rateType}
          <select name="rate_type_id" className={FIELD}><option value="">—</option>{(rateTypes.data ?? []).map((r: any) => <option key={r.id} value={r.id}>{[r.code, r.name].filter(Boolean).join(" · ")}</option>)}</select>
        </label>
        <label className="text-sm">{t.agencySpecial}
          <select name="agency_id" className={FIELD}><option value="">{t.allChannels}</option>{(agencies.data ?? []).map((a: any) => <option key={a.id} value={a.id}>{[a.code, a.name].filter(Boolean).join(" · ")}</option>)}</select>
        </label>
        <label className="text-sm">{t.adultMeal}<input name="adult_meal" type="number" step="0.01" min="0" placeholder="0" className={FIELD} /></label>
        <label className="text-sm">{t.childMeal}<input name="child_meal" type="number" step="0.01" min="0" placeholder="0" className={FIELD} /></label>
        <input type="hidden" name="pricing_model" value="PER_ROOM" />
        <label className="flex items-end gap-2 pb-2 text-sm"><input type="checkbox" name="is_refundable" value="true" defaultChecked /> {t.refundable}</label>
        <button className="rounded-xl bg-blue-600 px-3 py-2 text-sm font-medium text-white md:col-span-3 lg:col-span-4">{t.create}</button>
      </form>

      <div className="grid gap-3">
        {(plans.data ?? []).map((p: any) => (
          <details key={p.id} className="rounded-xl border bg-white">
            <summary className="flex cursor-pointer flex-wrap items-center gap-2 p-4 text-sm">
              <b>{p.code}</b>
              <span>{p.name}</span>
              <span className="rounded bg-slate-100 px-2 py-0.5 text-xs">{p.meal_plan}</span>
              {p.agency_id ? (
                <span className="rounded bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800">{t.agency}: {defName(agencies.data, p.agency_id)}</span>
              ) : (
                <span className="rounded bg-emerald-100 px-2 py-0.5 text-xs text-emerald-700">{t.general}</span>
              )}
              <span className="text-xs text-gray-500">{t.board}: {defName(boards.data, p.board_type_id)} · {t.rate}: {defName(rateTypes.data, p.rate_type_id)}</span>
              {p.active === false ? <span className="rounded bg-rose-100 px-2 py-0.5 text-xs text-rose-700">{t.inactive}</span> : null}
            </summary>
            <form action={updateRatePlan} className="grid gap-3 border-t p-4 md:grid-cols-3 lg:grid-cols-6">
              <input type="hidden" name="id" value={p.id} />
              <label className="text-sm">{t.mealCode}
                <select name="meal_plan" defaultValue={p.meal_plan} className={FIELD}>{MEALS.map((m) => <option key={m} value={m}>{t.mealLabels[m]}</option>)}</select>
              </label>
              <label className="text-sm">{t.boardType}
                <select name="board_type_id" defaultValue={p.board_type_id ?? ""} className={FIELD}><option value="">—</option>{(boards.data ?? []).map((b: any) => <option key={b.id} value={b.id}>{[b.code, b.name].filter(Boolean).join(" · ")}</option>)}</select>
              </label>
              <label className="text-sm">{t.rateType}
                <select name="rate_type_id" defaultValue={p.rate_type_id ?? ""} className={FIELD}><option value="">—</option>{(rateTypes.data ?? []).map((r: any) => <option key={r.id} value={r.id}>{[r.code, r.name].filter(Boolean).join(" · ")}</option>)}</select>
              </label>
              <label className="text-sm">{t.agency}
                <select name="agency_id" defaultValue={p.agency_id ?? ""} className={FIELD}><option value="">{t.allChannels}</option>{(agencies.data ?? []).map((a: any) => <option key={a.id} value={a.id}>{[a.code, a.name].filter(Boolean).join(" · ")}</option>)}</select>
              </label>
              <label className="text-sm">{t.adultExtra}<input name="adult_meal" type="number" step="0.01" min="0" defaultValue={p.adult_meal_cents ? p.adult_meal_cents / 100 : ""} className={FIELD} /></label>
              <label className="text-sm">{t.childExtra}<input name="child_meal" type="number" step="0.01" min="0" defaultValue={p.child_meal_cents ? p.child_meal_cents / 100 : ""} className={FIELD} /></label>
              <div className="flex items-end gap-3 pb-2 text-sm">
                <label className="flex items-center gap-1"><input type="checkbox" name="is_refundable" value="true" defaultChecked={p.is_refundable} /> {t.refund}</label>
                <label className="flex items-center gap-1"><input type="checkbox" name="active" value="true" defaultChecked={p.active !== false} /> {t.active}</label>
              </div>
              <button className="rounded-xl bg-blue-600 px-3 py-2 text-sm font-medium text-white md:col-span-3 lg:col-span-6">{t.save}</button>
            </form>
          </details>
        ))}
        {!(plans.data ?? []).length ? <p className="rounded-xl border bg-white p-4 text-sm text-gray-500">{t.empty}</p> : null}
      </div>
    </div>
  );
}
