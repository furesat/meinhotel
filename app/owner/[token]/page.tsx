import type { Metadata } from "next";
import Link from "next/link";
import { hotelToday } from "@/lib/front-office/metrics";
import type { AppLanguage } from "@/lib/i18n";
import { formatMoneyCents } from "@/lib/invoices/money";
import { createServiceClient } from "@/lib/supabase/service";
import { isMonth, previousMonth } from "@/lib/vacation-rentals/owner-statement";
import { getOwnerStatementStrings } from "@/lib/vacation-rentals/owner-statement-i18n";
import { statementLines } from "@/lib/vacation-rentals/owner-statement-mail";
import { recentMonths, upcomingStays } from "@/lib/vacation-rentals/owner-portal";
import { addDays } from "@/lib/vacation-rentals/portfolio";
import { loadOwnerPortal, loadPortalMonth, loadPortalOccupancy } from "@/server/vacation-rentals/owner-portal";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Eigentümerportal", robots: { index: false, follow: false } };

// Public owner portal behind a secret per-Objekt link: monthly statements and
// the next 90 days of occupancy. Stays are shown without guest names.
export default async function OwnerPortalPage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { token } = await params;
  const query = await searchParams;
  const service = createServiceClient();
  const portal = service ? await loadOwnerPortal(service, token) : null;
  const language = (portal?.hotel.default_language === "tr" || portal?.hotel.default_language === "en" ? portal.hotel.default_language : "de") as AppLanguage;
  const t = getOwnerStatementStrings(language);
  if (!service || !portal) {
    return (
      <main className="min-h-screen bg-slate-50 px-4 py-10 text-slate-900">
        <p className="mx-auto max-w-xl rounded-2xl border bg-white p-5 text-center">{service ? t.invalidLink : t.portalUnavailable}</p>
      </main>
    );
  }
  const { hotel, property, units } = portal;
  const locale = language === "tr" ? "tr-TR" : language === "en" ? "en-GB" : "de-AT";
  const today = hotelToday(hotel.timezone);
  const months = recentMonths(today);
  const month = typeof query.month === "string" && isMonth(query.month) && query.month < today.slice(0, 7) ? query.month : previousMonth(today);
  const [{ statement: s, entries }, occupancy] = await Promise.all([
    loadPortalMonth(service, hotel.id, property, month),
    loadPortalOccupancy(service, hotel.id, today),
  ]);
  const unitIds = new Set(units.map((u) => u.id));
  const upcoming = upcomingStays(occupancy.filter((o) => unitIds.has(o.roomId)), today, addDays(today, 90));
  const money = (c: number) => formatMoneyCents(c, hotel.currency ?? "EUR", locale);
  const monthLabel = (m: string) => new Intl.DateTimeFormat(locale, { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${m}-01T00:00:00Z`));
  const date = (d: string) => new Intl.DateTimeFormat(locale, { day: "2-digit", month: "2-digit", timeZone: "UTC" }).format(new Date(`${d}T00:00:00Z`));

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-6 text-slate-900">
      <div className="mx-auto max-w-3xl space-y-4">
        <header className="rounded-2xl border bg-white p-5">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-blue-700">{hotel.name}</p>
          <h1 className="mt-1 text-2xl font-semibold">{t.portalTitle} · {property.name}</h1>
          <p className="mt-1 text-sm text-slate-600">{t.portalIntro}</p>
        </header>

        <nav className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1" aria-label={t.month}>
          {months.map((m) => (
            <Link key={m} href={`/owner/${token}?month=${m}`} className={`shrink-0 rounded-full border px-3 py-1.5 text-sm ${m === month ? "bg-slate-900 text-white" : "bg-white"}`}>
              {monthLabel(m)}
            </Link>
          ))}
        </nav>

        <section className="space-y-3 rounded-2xl border bg-white p-5">
          <h2 className="text-lg font-semibold">{t.title} · {monthLabel(month)}</h2>
          <p className="text-sm text-slate-600">
            {t.occupancy.replace("{pct}", String(Math.round(s.occupancy * 100))).replace("{sold}", String(s.nightsSold)).replace("{available}", String(s.nightsAvailable))}
          </p>
          <table className="w-full text-sm">
            <tbody>
              {statementLines(s, t, money).map((line) => (
                <tr key={line.label} className={line.strong ? "border-t font-semibold" : ""}>
                  <td className="py-1 pr-3">{line.label}</td>
                  <td className="py-1 text-right tabular-nums">{money(line.cents)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="text-xs text-slate-500">{t.vat}: {money(s.vatCents)}</p>
          {s.stays.length ? (
            <div>
              <h3 className="mb-1 text-sm font-semibold">{t.stays}</h3>
              <ul className="divide-y text-sm">
                {s.stays.map((st) => (
                  <li key={st.id} className="flex justify-between gap-2 py-1">
                    <span>
                      {st.unit} · {date(st.checkIn)}–{date(st.checkOut)} · {st.source === "channel" ? t.sourceChannel : t.sourceReservation}
                    </span>
                    <span className="tabular-nums">{st.netCents === null ? "—" : money(st.netCents)}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <p className="text-sm text-slate-500">{t.noStays}</p>
          )}
          {entries.length ? (
            <ul className="divide-y text-sm">
              {entries.map((e) => (
                <li key={e.id} className="flex justify-between gap-2 py-1">
                  <span>{t.entryKinds[e.kind]} · {e.description}</span>
                  <span className="tabular-nums">{money(e.amountCents)}</span>
                </li>
              ))}
            </ul>
          ) : null}
        </section>

        <section className="rounded-2xl border bg-white p-5">
          <h2 className="text-lg font-semibold">{t.upcoming}</h2>
          {units.some((u) => upcoming.get(u.id)?.length) ? (
            <div className="mt-2 space-y-3">
              {units.map((u) => (
                <div key={u.id}>
                  <p className="text-sm font-semibold">{u.number}</p>
                  <ul className="mt-1 flex flex-wrap gap-1 text-xs">
                    {(upcoming.get(u.id) ?? []).map((stay) => (
                      <li key={`${stay.start}-${stay.end}`} className={`rounded-full px-2 py-1 ${stay.channel ? "bg-violet-100 text-violet-800" : "bg-blue-100 text-blue-800"}`}>
                        {date(stay.start)}–{date(stay.end)} · {t.nightsShort.replace("{n}", String(stay.nights))}
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          ) : (
            <p className="mt-2 text-sm text-slate-500">{t.noUpcoming}</p>
          )}
        </section>

        {hotel.contact_email || hotel.contact_phone ? (
          <footer className="text-center text-xs text-slate-500">
            {hotel.name} · {[hotel.contact_phone, hotel.contact_email].filter(Boolean).join(" · ")}
          </footer>
        ) : null}
      </div>
    </main>
  );
}
