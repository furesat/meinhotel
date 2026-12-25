import Link from "next/link";
import { createStartingRates } from "@/server/actions/rates";
import type { AppLanguage } from "@/lib/i18n";
import { rateManagementStrings } from "@/lib/rates/management-i18n";

type Category = { id: string; name: string; code: string | null; base_price_cents: number | null };
type Plan = { id: string; code: string; name: string; meal_plan: string };

/** Shown while the calendar has no future price: one price per category, done. */
export function StartingPrices({ language, currency, categories, plans }: { language: AppLanguage; currency: string; categories: Category[]; plans: Plan[] }) {
  const t = rateManagementStrings[language];
  // Breakfast is the usual offer of an Austrian hotel; the user sees and can change it.
  const preselected = plans.find((plan) => plan.meal_plan === "BB") ?? plans[0];
  return (
    <section className="space-y-3 rounded-xl border bg-card p-4">
      <div>
        <h2 className="text-lg font-semibold">{t.starting.title}</h2>
        <p className="text-sm text-muted-foreground">{t.starting.hint}</p>
      </div>
      {categories.length && preselected ? (
        <form action={createStartingRates} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="text-sm">{t.calendar.plan}
            <select name="rate_plan_id" defaultValue={preselected.id} className="h-10 w-full rounded-xl border bg-white px-3 text-sm">
              {plans.map((plan) => <option key={plan.id} value={plan.id}>{plan.name} ({plan.code})</option>)}
            </select>
          </label>
          {categories.map((category) => (
            <label key={category.id} className="text-sm">{category.name} ({currency})
              <input
                name={`price_${category.id}`}
                type="number"
                step="0.01"
                min="0"
                inputMode="decimal"
                defaultValue={category.base_price_cents ? category.base_price_cents / 100 : ""}
                className="h-10 w-full rounded-xl border bg-white px-3 text-sm"
              />
            </label>
          ))}
          <button className="h-10 self-end rounded-xl bg-blue-600 px-4 text-sm font-medium text-white sm:col-span-2 lg:col-span-4 lg:justify-self-start">{t.starting.submit}</button>
        </form>
      ) : (
        <p className="text-sm">{t.starting.noCategories} <Link href="/settings?section=rooms" className="underline">{t.starting.toRooms}</Link></p>
      )}
    </section>
  );
}
