/* eslint-disable @typescript-eslint/no-explicit-any */
import { createChildPricingRule } from "@/server/actions/rates";
import { getCurrentHotel, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getAppLanguage } from "@/lib/i18n";
import { rateManagementStrings } from "@/lib/rates/management-i18n";
import { RatesHeader, type RateSearchParams } from "@/components/rates/rates-header";

const pricingTypes = ["FREE", "FIXED", "PERCENTAGE_OF_ADULT_EXTRA", "PERCENTAGE_OF_BASE_RATE", "MEAL_ONLY"] as const;

export default async function Page({ searchParams }: { searchParams: RateSearchParams }) {
  const params = await searchParams;
  const language = await getAppLanguage();
  const t = rateManagementStrings[language].children;
  const user = await requireUser();
  const hotel = await getCurrentHotel(user.id);
  const supabase: any = await createClient();
  const [bands, plans, rooms, rules] = hotel
    ? await Promise.all([
        supabase.from("age_bands").select("*").eq("hotel_id", hotel.id).order("min_age"),
        supabase.from("rate_plans").select("*").eq("hotel_id", hotel.id),
        supabase.from("room_types").select("*").eq("hotel_id", hotel.id),
        supabase.from("child_pricing_rules").select("*, age_bands(name), rate_plans(code), room_types(name)").eq("hotel_id", hotel.id),
      ])
    : [{ data: [] }, { data: [] }, { data: [] }, { data: [] }];
  return (
    <div className="space-y-6">
      <RatesHeader language={language} title={t.title} params={params} />
      <form action={createChildPricingRule} className="grid gap-3 rounded-xl border bg-white p-4 md:grid-cols-4">
        <select name="rate_plan_id" className="input">
          {(plans.data ?? []).map((p: any) => <option key={p.id} value={p.id}>{p.code}</option>)}
        </select>
        <select name="room_type_id" className="input">
          <option value="">{t.allRooms}</option>
          {(rooms.data ?? []).map((r: any) => <option key={r.id} value={r.id}>{r.name}</option>)}
        </select>
        <select name="age_band_id" className="input">
          {(bands.data ?? []).map((b: any) => <option key={b.id} value={b.id}>{b.name}</option>)}
        </select>
        <select name="pricing_type" className="input">
          {pricingTypes.map((type) => <option key={type} value={type}>{t.labels[type]}</option>)}
        </select>
        <input name="value_cents" type="number" placeholder={t.valueCents} className="input" />
        <input name="percentage" type="number" placeholder={t.percent} className="input" />
        <input name="free_child_limit" type="number" placeholder={t.freeLimit} className="input" />
        <button className="rounded bg-blue-600 px-3 py-2 text-white">{t.addRule}</button>
      </form>
      <div className="grid gap-3">
        {(rules.data ?? []).map((r: any) => (
          <div key={r.id} className="rounded-xl border bg-white p-4">
            {r.rate_plans?.code} · {r.room_types?.name ?? t.all} · {r.age_bands?.name} · {t.labels[r.pricing_type] ?? r.pricing_type} · {r.value_cents} ¢ · {r.percentage}%
          </div>
        ))}
      </div>
    </div>
  );
}
