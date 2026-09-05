import Link from "next/link";

export default function RatesDashboardPage() {
  const cards = [
    ["Commercial Pricing", "/dashboard/rates/commercial", "Agency → Price Code → Contract → Period yönetimi"],
    ["Rate Calendar", "/dashboard/rates/calendar", "Günlük otel fiyatları ve kısıtlar"],
    ["Age Policy", "/dashboard/rates/age-policy", "Yaş bantları ve misafir sınıfları"],
    ["Child Pricing", "/dashboard/rates/child-pricing", "Hotel-daily çocuk fiyat kuralları"],
  ];
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">Rates</h1>
        <p className="text-sm text-gray-600">Ticari fiyat zinciri, günlük fiyatlar ve yaş/çocuk politikaları.</p>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        {cards.map(([label, href, hint]) => (
          <Link key={href} href={href} className="rounded-xl border bg-white p-5 shadow-sm hover:border-blue-300">
            <div className="font-medium">{label}</div>
            <div className="text-sm text-gray-500">{hint}</div>
          </Link>
        ))}
      </div>
    </div>
  );
}
