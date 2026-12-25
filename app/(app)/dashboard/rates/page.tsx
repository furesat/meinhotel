import Link from "next/link";
import { getAppLanguage } from "@/lib/i18n";
import { rateManagementStrings } from "@/lib/rates/management-i18n";

export async function generateMetadata() {
  const language = await getAppLanguage();
  return { title: `${rateManagementStrings[language].hub.title} | MeinHotel` };
}

export default async function RatesDashboardPage() {
  const t = rateManagementStrings[await getAppLanguage()];
  const cards = [
    { href: "/dashboard/rates/calendar", title: t.calendar.title, text: t.hub.calendar },
    { href: "/dashboard/rates/rate-plans", title: t.plans.title, text: t.hub.plans },
    { href: "/dashboard/rates/age-policy", title: t.age.title, text: t.hub.age },
    { href: "/dashboard/rates/child-pricing", title: t.children.title, text: t.hub.children },
  ];
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">{t.hub.title}</h1>
        <p className="text-sm text-muted-foreground">{t.hub.subtitle}</p>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        {cards.map((card) => (
          <Link key={card.href} href={card.href} className="rounded-xl border bg-card p-5 shadow-sm hover:border-blue-300">
            <div className="font-medium">{card.title}</div>
            <div className="text-sm text-muted-foreground">{card.text}</div>
          </Link>
        ))}
      </div>
    </div>
  );
}
