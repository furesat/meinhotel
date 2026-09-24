import Link from "next/link";
import { NoHotelState } from "@/components/no-hotel-state";
import { PrintButton } from "@/components/payments/print-button";
import { getCurrentMembership, requireUser } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/permissions";
import { hotelToday } from "@/lib/front-office/metrics";
import { getAppLanguage } from "@/lib/i18n";
import { kbsStrings } from "@/lib/kbs/i18n";
import type { KbsRow } from "@/lib/kbs/police-list";
import { createClient } from "@/lib/supabase/server";
import { loadKbsLists } from "@/server/kbs/service";

export default async function PoliceListPage({ searchParams }: { searchParams?: Promise<Record<string, string | string[] | undefined>> }) {
  const language = await getAppLanguage();
  const t = kbsStrings[language];
  const user = await requireUser();
  const membership = await getCurrentMembership(user.id);
  if (!membership) return <NoHotelState />;
  const hotel = membership.hotel;
  if (!hasPermission(membership.role, "reservation.check_in")) {
    return <p className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{t.forbidden}</p>;
  }
  const params = (await searchParams) ?? {};
  const date = typeof params.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(params.date) ? params.date : hotelToday(hotel.timezone);
  const supabase = await createClient();
  const { lists, error } = await loadKbsLists(supabase, hotel.id, date);
  const settings = (hotel.settings && typeof hotel.settings === "object" ? hotel.settings : {}) as Record<string, unknown>;
  const notification = ((settings.hotelDefinition as Record<string, unknown> | undefined)?.notification ?? {}) as Record<string, unknown>;
  const mode = notification.kbsMode === "police" || notification.kbsMode === "gendarmerie" ? notification.kbsMode : "none";

  return (
    <div className="space-y-4">
      <header className="rounded-2xl border bg-card p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.22em] text-blue-700">{t.eyebrow}</p>
            <h1 className="text-2xl font-semibold sm:text-3xl">{t.title}</h1>
            <p className="mt-1 max-w-3xl text-sm text-muted-foreground">{t.subtitle}</p>
          </div>
          <PrintButton label={t.print} />
        </div>
        <form className="mt-4 flex flex-wrap items-end gap-2 print:hidden">
          <label className="grid gap-1 text-xs text-muted-foreground">
            {t.date}
            <input type="date" name="date" defaultValue={date} className="h-10 rounded-xl border px-3 text-sm text-foreground" />
          </label>
          <button className="h-10 rounded-xl bg-primary px-4 text-sm text-primary-foreground">{t.show}</button>
          <a href={`/police-list/export?date=${date}`} className="inline-flex h-10 items-center rounded-xl border px-4 text-sm">
            {t.csv}
          </a>
        </form>
        <p className="mt-3 text-sm">
          <span className="text-muted-foreground">{t.mode}:</span> <strong>{t.modes[mode]}</strong> ·{" "}
          <Link className="text-blue-700 underline print:hidden" href="/settings?section=hotel-defaults&open=notification">
            {t.settings}
          </Link>
        </p>
        <p className="mt-1 text-xs text-muted-foreground print:hidden">{t.transportNote}</p>
      </header>

      {error ? <p className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{t.loadError.replace("{msg}", error)}</p> : null}
      <p
        className={`rounded-xl border p-3 text-sm ${lists.incomplete ? "border-amber-200 bg-amber-50 text-amber-800" : "border-emerald-200 bg-emerald-50 text-emerald-700"}`}
      >
        {lists.incomplete ? t.incomplete.replace("{n}", String(lists.incomplete)) : t.allComplete}
      </p>

      <List title={t.arrivals} rows={lists.arrivals} t={t} />
      <List title={t.departures} rows={lists.departures} t={t} />
      <List title={t.inHouse} rows={lists.inHouse} t={t} />
    </div>
  );
}

function List({ title, rows, t }: { title: string; rows: KbsRow[]; t: (typeof kbsStrings)["tr"] }) {
  return (
    <section className="rounded-2xl border bg-white p-4 print:break-inside-avoid">
      <h2 className="font-semibold">
        {title} <span className="text-sm font-normal text-muted-foreground">({rows.length})</span>
      </h2>
      {!rows.length ? <p className="mt-2 text-sm text-muted-foreground">{t.empty}</p> : null}
      {rows.length ? (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[720px] text-sm">
            <thead className="text-left text-xs uppercase text-muted-foreground">
              <tr>
                <th className="py-2 pr-3">{t.cols.room}</th>
                <th className="py-2 pr-3">{t.cols.name}</th>
                <th className="py-2 pr-3">{t.cols.id}</th>
                <th className="py-2 pr-3">{t.cols.nationality}</th>
                <th className="py-2 pr-3">{t.cols.birth}</th>
                <th className="py-2 pr-3">{t.cols.stay}</th>
                <th className="py-2">{t.cols.missing}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.stayGuestId} className={`border-t ${row.issues.length ? "bg-amber-50/60" : ""}`}>
                  <td className="py-2 pr-3 font-medium">{row.roomNumber ?? "—"}</td>
                  <td className="py-2 pr-3">
                    <Link className="underline-offset-2 hover:underline" href={`/reservations?selected=${row.reservationId}&tab=guest`}>
                      {`${row.guest.first_name ?? ""} ${row.guest.last_name ?? ""}`.trim() || "—"}
                    </Link>
                  </td>
                  <td className="py-2 pr-3 tabular-nums">
                    <span className="mr-1 text-xs text-muted-foreground">{t.citizen[row.citizen]}</span>
                    {row.guest.document_number ?? "—"}
                  </td>
                  <td className="py-2 pr-3">{row.guest.nationality ?? "—"}</td>
                  <td className="py-2 pr-3 tabular-nums">{row.guest.date_of_birth ?? "—"}</td>
                  <td className="py-2 pr-3 tabular-nums">
                    {row.arrivalDate} – {row.departureDate}
                  </td>
                  <td className="py-2 text-amber-800">{row.issues.map((issue) => t.issues[issue]).join(", ")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </section>
  );
}
