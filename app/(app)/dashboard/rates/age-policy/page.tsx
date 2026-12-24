/* eslint-disable @typescript-eslint/no-explicit-any */
import { createAgeBand } from "@/server/actions/rates";
import { getCurrentHotel, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getAppLanguage } from "@/lib/i18n";
import { rateManagementStrings } from "@/lib/rates/management-i18n";
import { RatesHeader, type RateSearchParams } from "@/components/rates/rates-header";

const guestTypes = ["infant", "child", "teen", "adult"] as const;

export default async function Page({ searchParams }: { searchParams: RateSearchParams }) {
  const params = await searchParams;
  const language = await getAppLanguage();
  const t = rateManagementStrings[language].age;
  const user = await requireUser();
  const hotel = await getCurrentHotel(user.id);
  const supabase: any = await createClient();
  const { data = [] } = hotel
    ? await supabase.from("age_bands").select("*").eq("hotel_id", hotel.id).order("min_age")
    : { data: [] };

  return (
    <div className="space-y-6">
      <RatesHeader language={language} title={t.title} params={params} />
      <form action={createAgeBand} className="grid gap-3 rounded-xl border bg-white p-4 md:grid-cols-6">
        <input name="name" placeholder={t.name} className="input" />
        <input name="min_age" type="number" placeholder={t.min} className="input" />
        <input name="max_age" type="number" placeholder={t.max} className="input" />
        <select name="guest_type" className="input">
          {guestTypes.map((type) => <option key={type} value={type}>{t.types[type]}</option>)}
        </select>
        <label className="text-sm"><input type="checkbox" name="counts_as_occupant" value="true" /> {t.occupant}</label>
        <label className="text-sm"><input type="checkbox" name="counts_as_adult" value="true" /> {t.adult}</label>
        <button className="rounded bg-blue-600 px-3 py-2 text-white md:col-span-6">{t.add}</button>
      </form>
      <div className="rounded-xl border bg-white">
        <table className="w-full text-sm">
          <tbody>
            {data.map((band: any) => (
              <tr key={band.id} className="border-t">
                <td className="p-3 font-medium">{band.name}</td>
                <td>{band.min_age}-{band.max_age}</td>
                <td>{t.types[band.guest_type] ?? band.guest_type}</td>
                <td>{band.counts_as_occupant ? t.occupant : ""} {band.counts_as_adult ? t.adult : ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
