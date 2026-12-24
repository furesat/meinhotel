/* eslint-disable @typescript-eslint/no-explicit-any */
import { NoHotelState } from "@/components/no-hotel-state";
import { PrintButton } from "@/components/payments/print-button";
import { ConfirmSubmit } from "@/components/ui/confirm-submit";
import { VrTabs } from "@/components/vacation-rentals/vr-tabs";
import { getCurrentMembership, requireUser } from "@/lib/auth";
import { hotelToday } from "@/lib/front-office/metrics";
import { getAppLanguage } from "@/lib/i18n";
import { translateActionMessage } from "@/lib/messages/action-messages";
import { formatMoneyCents } from "@/lib/invoices/money";
import { createClient } from "@/lib/supabase/server";
import { isMonth, OWNER_ENTRY_KINDS, previousMonth } from "@/lib/vacation-rentals/owner-statement";
import { getOwnerStatementStrings } from "@/lib/vacation-rentals/owner-statement-i18n";
import { statementLines } from "@/lib/vacation-rentals/owner-statement-mail";
import { vacationRentalTabs } from "@/lib/vacation-rentals/tabs";
import { addOwnerEntry, deleteOwnerEntry, revokeOwnerLink, rotateOwnerLink, sendOwnerLink, sendOwnerStatement } from "@/server/actions/vacation-rentals";
import { headers } from "next/headers";
import { loadOwnerStatement } from "@/server/vacation-rentals/owner-statement";
import type { VrProperty } from "@/server/vacation-rentals/portfolio";

const input = "h-10 w-full rounded-xl border bg-white px-3 text-sm";
const button = "inline-flex h-10 items-center justify-center rounded-xl bg-primary px-4 text-sm font-medium text-primary-foreground";
const secondary = "inline-flex h-9 items-center justify-center rounded-xl border bg-white px-3 text-sm";

// Eigentümerabrechnung: pick an Objekt and a month; the statement is computed
// from stays, issued invoices, the Objekt's commission / cleaning fee and the
// month's manual entries. Printable (browser → PDF) and e-mailable.
export default async function OwnerStatementPage({ searchParams }: { searchParams?: Promise<Record<string, string | string[] | undefined>> }) {
  const language = await getAppLanguage();
  const t = getOwnerStatementStrings(language);
  const locale = language === "tr" ? "tr-TR" : language === "en" ? "en-GB" : "de-AT";
  const user = await requireUser();
  const membership = await getCurrentMembership(user.id);
  if (!membership) return <NoHotelState />;
  const hotel = membership.hotel;
  const params = (await searchParams) ?? {};
  const message = typeof params.message === "string" ? params.message : null;
  const error = typeof params.error === "string" ? params.error : null;
  const header = (
    <>
      <header className="rounded-2xl border bg-card p-4 print:hidden sm:p-5">
        <h1 className="text-2xl font-semibold sm:text-3xl">{t.title}</h1>
        <p className="mt-1 max-w-3xl text-sm text-muted-foreground">{t.subtitle}</p>
      </header>
      <div className="print:hidden">
        <VrTabs tabs={vacationRentalTabs(language)} active="/apartments/owners" />
      </div>
      {message ? <p className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800 print:hidden">{message}</p> : null}
      {error ? <p className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700 print:hidden">{translateActionMessage(error, language)}</p> : null}
    </>
  );
  if (!["owner", "manager"].includes(membership.role)) {
    return (
      <div className="space-y-4">
        {header}
        <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">{t.forbidden}</p>
      </div>
    );
  }

  const supabase = await createClient();
  const { data: propertyRows } = await (supabase.from("vr_properties" as never) as any).select("*").eq("hotel_id", hotel.id).order("name");
  const properties = (propertyRows ?? []) as VrProperty[];
  if (!properties.length) {
    return (
      <div className="space-y-4">
        {header}
        <p className="rounded-xl border bg-white p-4 text-sm text-muted-foreground">{t.noProperties}</p>
      </div>
    );
  }
  const today = hotelToday(hotel.timezone);
  const month = typeof params.month === "string" && isMonth(params.month) ? params.month : previousMonth(today);
  const property = properties.find((p) => p.id === params.property) ?? properties[0];
  const [{ available, entries, statement: s }, linkRes] = await Promise.all([
    loadOwnerStatement(supabase, hotel.id, property, month),
    (supabase.from("vr_owner_links" as never) as any).select("token, revoked_at, last_viewed_at").eq("hotel_id", hotel.id).eq("property_id", property.id).maybeSingle(),
  ]);
  const portalAvailable = !linkRes.error;
  const portalLink = linkRes.data && !linkRes.data.revoked_at ? (linkRes.data as { token: string; last_viewed_at: string | null }) : null;
  const h = await headers();
  const origin = process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/$/, "") ?? `${h.get("x-forwarded-proto") ?? "https"}://${h.get("x-forwarded-host") ?? h.get("host") ?? "app.fures.tech"}`;
  const money = (c: number) => formatMoneyCents(c, hotel.currency ?? "EUR", locale);
  const monthLabel = new Intl.DateTimeFormat(locale, { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${month}-01T00:00:00Z`));
  const date = (d: string) => new Intl.DateTimeFormat(locale, { day: "2-digit", month: "2-digit", timeZone: "UTC" }).format(new Date(`${d}T00:00:00Z`));
  const hidden = (
    <>
      <input type="hidden" name="property_id" value={property.id} />
      <input type="hidden" name="month" value={month} />
    </>
  );

  return (
    <div className="space-y-4">
      {header}
      {!available ? <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800 print:hidden">{t.unavailable}</p> : null}

      <form className="flex flex-wrap items-end gap-2 rounded-2xl border bg-white p-3 print:hidden">
        <label className="grid min-w-[12rem] flex-1 gap-1 text-xs text-muted-foreground">
          {t.property}
          <select name="property" defaultValue={property.id} className={`${input} text-foreground`}>
            {properties.map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>
        </label>
        <label className="grid gap-1 text-xs text-muted-foreground">
          {t.month}
          <input type="month" name="month" defaultValue={month} className={`${input} text-foreground`} />
        </label>
        <button className={button}>{t.show}</button>
      </form>

      <section className="space-y-4 rounded-2xl border bg-white p-4 sm:p-6 print:border-0 print:p-0">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-xs uppercase tracking-[0.2em] text-muted-foreground">{hotel.name}</p>
            <h2 className="text-xl font-semibold">{t.title} · {property.name}</h2>
            <p className="text-sm text-muted-foreground">{t.period}: {monthLabel}</p>
          </div>
          <div className="text-right text-sm">
            <p>{t.owner}: {property.owner_name ?? "—"}</p>
            {property.owner_iban ? <p className="font-mono text-xs">{t.iban}: {property.owner_iban}</p> : null}
          </div>
        </div>

        <p className="text-sm text-muted-foreground">
          {t.occupancy.replace("{pct}", String(Math.round(s.occupancy * 100))).replace("{sold}", String(s.nightsSold)).replace("{available}", String(s.nightsAvailable))}
        </p>
        {s.uninvoicedStays ? <p className="rounded-lg bg-amber-50 p-2 text-xs text-amber-800 print:hidden">⚠ {t.warnUninvoiced.replace("{n}", String(s.uninvoicedStays))}</p> : null}

        <div>
          <h3 className="mb-2 text-sm font-semibold">{t.stays}</h3>
          {s.stays.length ? (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[32rem] text-sm">
                <thead className="text-left text-xs text-muted-foreground">
                  <tr>
                    <th className="py-1 pr-2">{t.unit}</th>
                    <th className="py-1 pr-2">{t.guest}</th>
                    <th className="py-1 pr-2">{t.dates}</th>
                    <th className="py-1 pr-2">{t.source}</th>
                    <th className="py-1 text-right">{t.net}</th>
                  </tr>
                </thead>
                <tbody>
                  {s.stays.map((st) => (
                    <tr key={st.id} className="border-t">
                      <td className="py-1 pr-2">{st.unit}</td>
                      <td className="max-w-[12rem] truncate py-1 pr-2">{st.guest}</td>
                      <td className="py-1 pr-2">{date(st.checkIn)}–{date(st.checkOut)}</td>
                      <td className="py-1 pr-2">{st.source === "channel" ? t.sourceChannel : t.sourceReservation}</td>
                      <td className="py-1 text-right">{st.netCents === null ? <span className="text-xs text-muted-foreground">{st.source === "channel" ? "—" : t.notInvoiced}</span> : money(st.netCents)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">{t.noStays}</p>
          )}
          {s.stays.some((st) => st.source === "channel") ? <p className="mt-1 text-xs text-muted-foreground print:hidden">{t.channelHint}</p> : null}
        </div>

        <div>
          <h3 className="mb-2 text-sm font-semibold">{t.summary}</h3>
          <table className="w-full max-w-lg text-sm">
            <tbody>
              {statementLines(s, t, money).map((line) => (
                <tr key={line.label} className={line.strong ? "border-t font-semibold" : ""}>
                  <td className="py-1 pr-3">{line.label}</td>
                  <td className="py-1 text-right tabular-nums">{money(line.cents)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-2 text-xs text-muted-foreground">{t.vat}: {money(s.vatCents)}</p>
          <p className="mt-1 text-xs text-muted-foreground">{t.disclaimer}</p>
        </div>

        {entries.length ? (
          <div>
            <h3 className="mb-2 text-sm font-semibold">{t.entries}</h3>
            <ul className="space-y-1 text-sm">
              {entries.map((e) => (
                <li key={e.id} className="flex items-center justify-between gap-2 border-t py-1">
                  <span className="min-w-0 truncate">
                    {t.entryKinds[e.kind]} · {e.description}
                    {e.kind === "revenue" && e.taxRatePercent ? ` · ${e.taxRatePercent}%` : ""}
                  </span>
                  <span className="flex shrink-0 items-center gap-2">
                    <span className="tabular-nums">{money(e.amountCents)}</span>
                    <form action={deleteOwnerEntry} className="print:hidden">
                      <input type="hidden" name="id" value={e.id} />
                      {hidden}
                      <ConfirmSubmit message={`${t.remove}?`} className="text-xs text-red-700 underline">{t.remove}</ConfirmSubmit>
                    </form>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </section>

      {available ? (
        <form action={addOwnerEntry} className="grid gap-2 rounded-2xl border bg-white p-3 sm:grid-cols-[auto,1fr,8rem,6rem,auto] sm:items-end print:hidden">
          {hidden}
          <select name="kind" defaultValue="revenue" className={input} aria-label={t.entries}>
            {OWNER_ENTRY_KINDS.map((k) => (
              <option key={k} value={k}>{t.entryKinds[k]}</option>
            ))}
          </select>
          <input name="description" required maxLength={200} placeholder={t.description} className={input} />
          <input name="amount" required inputMode="decimal" placeholder={t.amount} className={input} />
          <input name="tax_rate_percent" inputMode="decimal" placeholder={t.taxRate} defaultValue="10" className={input} aria-label={t.taxRate} />
          <button className={secondary}>{t.add}</button>
        </form>
      ) : null}

      {portalAvailable ? (
        <section className="space-y-2 rounded-2xl border bg-white p-3 print:hidden">
          <h3 className="text-sm font-semibold">{t.portalLink}</h3>
          <p className="text-xs text-muted-foreground">{t.portalHint}</p>
          {portalLink ? <input readOnly value={`${origin}/owner/${portalLink.token}`} aria-label={t.portalLink} className="h-9 w-full rounded-lg border bg-slate-50 px-2 font-mono text-[11px]" /> : null}
          <div className="flex flex-wrap gap-2">
            <form action={rotateOwnerLink}>
              {hidden}
              <button className={secondary}>{portalLink ? t.portalRotate : t.portalCreate}</button>
            </form>
            {portalLink ? (
              <>
                <form action={sendOwnerLink}>
                  {hidden}
                  <button className={secondary} disabled={!property.owner_email} title={property.owner_email ? undefined : t.noOwnerEmail}>
                    {t.portalSend}
                  </button>
                </form>
                <form action={revokeOwnerLink}>
                  {hidden}
                  <ConfirmSubmit message={`${t.portalRevoke}?`} className="inline-flex h-9 items-center rounded-xl border bg-white px-3 text-sm text-red-700">
                    {t.portalRevoke}
                  </ConfirmSubmit>
                </form>
              </>
            ) : null}
          </div>
        </section>
      ) : null}

      <div className="flex flex-wrap gap-2 print:hidden">
        <PrintButton label={t.print} />
        <form action={sendOwnerStatement}>
          {hidden}
          <button className={secondary} disabled={!property.owner_email} title={property.owner_email ? undefined : t.noOwnerEmail}>
            {t.email}
          </button>
        </form>
      </div>
    </div>
  );
}
