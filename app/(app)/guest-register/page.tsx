import { countryLabel } from "@/lib/geo/countries";
import { HotelDate } from "@/components/i18n/hotel-date";
import Link from "next/link";
import { NoHotelState } from "@/components/no-hotel-state";
import { PrintButton } from "@/components/payments/print-button";
import { getCurrentMembership, requireUser } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/permissions";
import { hotelToday } from "@/lib/front-office/metrics";
import { registrationStrings } from "@/lib/front-office/registration-i18n";
import { getAppLanguage } from "@/lib/i18n";
import { translateActionMessage } from "@/lib/messages/action-messages";
import { formatMoneyCents } from "@/lib/invoices/money";
import { buildGuestRegister, monthPeriod, registerByArea } from "@/lib/meldewesen/guest-register";
import { createClient } from "@/lib/supabase/server";
import { loadRegisterAreas, loadRegisterCards } from "@/server/meldewesen/guest-register";

const copy = {
  de: {
    eyebrow: "Meldewesen",
    title: "Gästeverzeichnis",
    subtitle: "Monatliches Gästeverzeichnis nach Meldegesetz mit Prüfung der Pflichtangaben, Nächtigungen und Ortstaxe.",
    month: "Monat",
    show: "Anzeigen",
    csv: "CSV herunterladen",
    print: "Drucken",
    guests: "Gäste",
    nights: "Nächtigungen",
    liable: "Ortstaxepflichtig",
    exempt: "Befreit",
    tax: "Ortstaxe",
    taxPercent: "Prozentuelle Ortstaxe – Beträge stehen auf den Rechnungen.",
    incomplete: "{n} Einträge mit fehlenden Pflichtangaben.",
    complete: "Alle Pflichtangaben vollständig.",
    empty: "Keine Nächtigungen in diesem Monat.",
    notAt: "Die Regeln gelten für Betriebe in Österreich (Land des Hotels: {country}).",
    cols: { stay: "An – Ab", nights: "Nächte", room: "Zi.", name: "Name", birth: "Geburt", nationality: "Staatsang.", residence: "Wohnsitz", document: "Reisedokument", missing: "Fehlt" },
    forbidden: "Sie haben keine Berechtigung für das Gästeverzeichnis.",
    area: "Gemeinde",
    allAreas: "Alle Gemeinden",
    byArea: "Nach Gemeinde (Meldung / Ortstaxe je Gemeinde)",
  },
  en: {
    eyebrow: "Guest registration",
    title: "Guest register",
    subtitle: "Monthly guest register (Austrian Meldegesetz) with required-field check, overnight stays and city tax.",
    month: "Month",
    show: "Show",
    csv: "Download CSV",
    print: "Print",
    guests: "Guests",
    nights: "Overnight stays",
    liable: "City-tax liable",
    exempt: "Exempt",
    tax: "City tax",
    taxPercent: "Percentage city tax – amounts are on the invoices.",
    incomplete: "{n} entries with missing required data.",
    complete: "All required data complete.",
    empty: "No overnight stays this month.",
    notAt: "The rules apply to properties in Austria (hotel country: {country}).",
    cols: { stay: "Arr – Dep", nights: "Nights", room: "Rm", name: "Name", birth: "Birth", nationality: "Nationality", residence: "Residence", document: "Travel document", missing: "Missing" },
    forbidden: "You are not allowed to view the guest register.",
    area: "Municipality",
    allAreas: "All municipalities",
    byArea: "By municipality (report / city tax per municipality)",
  },
  tr: {
    eyebrow: "Misafir bildirimi",
    title: "Misafir Defteri (Gästeverzeichnis)",
    subtitle: "Avusturya Meldegesetz'e göre aylık misafir defteri: zorunlu alan kontrolü, geceleme sayısı ve Ortstaxe.",
    month: "Ay",
    show: "Göster",
    csv: "CSV indir",
    print: "Yazdır",
    guests: "Misafir",
    nights: "Geceleme",
    liable: "Ortstaxe'ye tabi",
    exempt: "Muaf",
    tax: "Ortstaxe",
    taxPercent: "Yüzdelik Ortstaxe – tutarlar faturalarda.",
    incomplete: "{n} kayıtta zorunlu bilgi eksik.",
    complete: "Tüm zorunlu bilgiler tam.",
    empty: "Bu ay geceleme yok.",
    notAt: "Kurallar Avusturya'daki işletmeler içindir (otelin ülkesi: {country}).",
    cols: { stay: "Giriş – Çıkış", nights: "Gece", room: "Oda", name: "Ad", birth: "Doğum", nationality: "Uyruk", residence: "İkamet", document: "Seyahat belgesi", missing: "Eksik" },
    forbidden: "Misafir defterini görme yetkiniz yok.",
    area: "Belediye",
    allAreas: "Tüm belediyeler",
    byArea: "Belediyeye göre (her belediyeye ayrı bildirim / Ortstaxe)",
  },
};

export default async function GuestRegisterPage({ searchParams }: { searchParams?: Promise<Record<string, string | string[] | undefined>> }) {
  const language = await getAppLanguage();
  const t = copy[language];
  const fieldLabels = registrationStrings[language].fields;
  const locale = language === "tr" ? "tr-TR" : language === "en" ? "en-GB" : "de-AT";
  const user = await requireUser();
  const membership = await getCurrentMembership(user.id);
  if (!membership) return <NoHotelState />;
  const hotel = membership.hotel;
  if (!hasPermission(membership.role, "reservation.check_in")) {
    return <p className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{t.forbidden}</p>;
  }
  const params = (await searchParams) ?? {};
  const currentMonth = hotelToday(hotel.timezone).slice(0, 7);
  const requested = typeof params.month === "string" ? params.month : currentMonth;
  const period = monthPeriod(requested) ?? monthPeriod(currentMonth)!;
  const month = period.start.slice(0, 7);
  const supabase = await createClient();
  const { cards, error } = await loadRegisterCards(supabase, hotel.id, period);
  // Ferienwohnungen in other municipalities: their own Ortstaxe and report.
  const areaContext = await loadRegisterAreas(supabase, hotel as Parameters<typeof loadRegisterAreas>[1]);
  const full = buildGuestRegister(cards, period, areaContext.policyFor);
  const areas = registerByArea(full, areaContext.areaOf);
  const area = typeof params.area === "string" && areas.some((a) => a.key === params.area) ? params.area : "";
  const summary = area ? areas.find((a) => a.key === area)!.summary : full;
  const country = (hotel as { country?: string | null }).country ?? "";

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
            {t.month}
            <input type="month" name="month" defaultValue={month} className="h-10 rounded-xl border px-3 text-sm text-foreground" />
          </label>
          {areas.length > 1 ? (
            <label className="grid gap-1 text-xs text-muted-foreground">
              {t.area}
              <select name="area" defaultValue={area} className="h-10 rounded-xl border bg-white px-3 text-sm text-foreground">
                <option value="">{t.allAreas}</option>
                {areas.map((a) => (
                  <option key={a.key} value={a.key}>{a.label}</option>
                ))}
              </select>
            </label>
          ) : null}
          <button className="h-10 rounded-xl bg-primary px-4 text-sm text-primary-foreground">{t.show}</button>
          <a href={`/guest-register/export?${new URLSearchParams({ month, ...(area ? { area } : {}) }).toString()}`} className="inline-flex h-10 items-center rounded-xl border px-4 text-sm">
            {t.csv}
          </a>
        </form>
        {country.toUpperCase() !== "AT" ? <p className="mt-2 text-xs text-amber-700">{t.notAt.replace("{country}", country || "—")}</p> : null}
      </header>

      {error ? <p className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{translateActionMessage(error, language)}</p> : null}

      <section className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        <Metric label={t.guests} value={String(summary.guests)} />
        <Metric label={t.nights} value={String(summary.nights)} strong />
        <Metric label={t.liable} value={String(summary.liableNights)} />
        <Metric label={t.exempt} value={String(summary.exemptNights)} />
        <Metric label={t.tax} value={summary.cityTaxCents === null ? "%" : formatMoneyCents(summary.cityTaxCents, hotel.currency, locale)} />
      </section>
      {summary.cityTaxCents === null ? <p className="text-xs text-muted-foreground">{t.taxPercent}</p> : null}

      {areas.length > 1 && !area ? (
        <section className="rounded-2xl border bg-white p-4">
          <h2 className="mb-2 text-sm font-semibold">{t.byArea}</h2>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[28rem] text-sm">
              <thead className="text-left text-xs uppercase text-muted-foreground">
                <tr>
                  <th className="py-1 pr-3">{t.area}</th>
                  <th className="py-1 pr-3 text-right">{t.guests}</th>
                  <th className="py-1 pr-3 text-right">{t.nights}</th>
                  <th className="py-1 pr-3 text-right">{t.liable}</th>
                  <th className="py-1 text-right">{t.tax}</th>
                </tr>
              </thead>
              <tbody>
                {areas.map((a) => (
                  <tr key={a.key} className="border-t">
                    <td className="py-1 pr-3">
                      <Link className="underline-offset-2 hover:underline" href={`/guest-register?${new URLSearchParams({ month, area: a.key }).toString()}`}>
                        {a.label}
                      </Link>
                    </td>
                    <td className="py-1 pr-3 text-right tabular-nums">{a.summary.guests}</td>
                    <td className="py-1 pr-3 text-right tabular-nums">{a.summary.nights}</td>
                    <td className="py-1 pr-3 text-right tabular-nums">{a.summary.liableNights}</td>
                    <td className="py-1 text-right tabular-nums">{a.summary.cityTaxCents === null ? "%" : formatMoneyCents(a.summary.cityTaxCents, hotel.currency, locale)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      <p
        className={`rounded-xl border p-3 text-sm ${summary.incomplete ? "border-amber-200 bg-amber-50 text-amber-800" : "border-emerald-200 bg-emerald-50 text-emerald-700"}`}
      >
        {summary.incomplete ? t.incomplete.replace("{n}", String(summary.incomplete)) : t.complete}
      </p>

      <section className="rounded-2xl border bg-white p-4">
        {!summary.rows.length ? <p className="text-sm text-muted-foreground">{t.empty}</p> : null}
        {summary.rows.length ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] text-sm">
              <thead className="text-left text-xs uppercase text-muted-foreground">
                <tr>
                  <th className="py-2 pr-3">{t.cols.stay}</th>
                  <th className="py-2 pr-3 text-right">{t.cols.nights}</th>
                  <th className="py-2 pr-3">{t.cols.room}</th>
                  <th className="py-2 pr-3">{t.cols.name}</th>
                  <th className="py-2 pr-3">{t.cols.birth}</th>
                  <th className="py-2 pr-3">{t.cols.nationality}</th>
                  <th className="py-2 pr-3">{t.cols.residence}</th>
                  <th className="py-2 pr-3">{t.cols.document}</th>
                  <th className="py-2">{t.cols.missing}</th>
                </tr>
              </thead>
              <tbody>
                {summary.rows.map((row) => (
                  <tr key={row.id} className={`border-t align-top ${row.missing.length ? "bg-amber-50/60" : ""}`}>
                    <td className="py-2 pr-3 tabular-nums">
                      <HotelDate value={row.arrival_date} to={row.departure_date} />
                    </td>
                    <td className="py-2 pr-3 text-right tabular-nums">
                      {row.nightsInPeriod}
                      {row.liable ? "" : " *"}
                    </td>
                    <td className="py-2 pr-3">{row.roomNumber ?? "—"}</td>
                    <td className="py-2 pr-3">
                      <Link className="underline-offset-2 hover:underline" href={`/reservations/${row.reservationId}/registration?card=${row.id}`}>
                        {[row.legal_last_name, row.legal_first_name].filter(Boolean).join(", ") || "—"}
                      </Link>
                    </td>
                    <td className="py-2 pr-3 tabular-nums">{row.birth_date ?? (row.age_at_checkin != null ? `${row.age_at_checkin} J.` : "—")}</td>
                    <td className="py-2 pr-3">{countryLabel(row.nationality, language) || "—"}</td>
                    <td className="py-2 pr-3">{[row.address_line, [row.zip, row.city].filter(Boolean).join(" "), countryLabel(row.country, language)].filter(Boolean).join(", ") || "—"}</td>
                    <td className="py-2 pr-3">
                      {[row.document_type, row.document_number, row.document_issue_date, row.document_issued_by].filter(Boolean).join(" · ") || "—"}
                    </td>
                    <td className="py-2 text-amber-800">{row.missing.map((field) => fieldLabels[field] ?? field).join(", ")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </section>
    </div>
  );
}

function Metric({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="min-w-0 rounded-2xl border bg-white p-3">
      <p className="text-xs uppercase text-muted-foreground">{label}</p>
      <p className={`${strong ? "text-xl" : "text-lg"} break-words font-semibold tabular-nums`}>{value}</p>
    </div>
  );
}
