import { getAccountStrings } from "@/lib/account/i18n";
import { headers } from "next/headers";
import { NoHotelState } from "@/components/no-hotel-state";
import { ConfirmSubmit } from "@/components/ui/confirm-submit";
import { VrTabs } from "@/components/vacation-rentals/vr-tabs";
import { vacationRentalTabs } from "@/lib/vacation-rentals/tabs";
import { loadMemberDirectory, type MemberDirectoryEntry } from "@/server/members/directory";
import { getCurrentMembership, requireUser } from "@/lib/auth";
import { hotelToday } from "@/lib/front-office/metrics";
import { getAppLanguage } from "@/lib/i18n";
import { translateActionMessage } from "@/lib/messages/action-messages";
import { formatMoneyCents } from "@/lib/invoices/money";
import { createClient } from "@/lib/supabase/server";
import { getTurnoverStrings } from "@/lib/vacation-rentals/turnover-i18n";
import { getCheckinAdminStrings } from "@/lib/vacation-rentals/checkin-admin-i18n";
import { getVacationRentalStrings, vacationRentalsEnabled, type VacationRentalStrings } from "@/lib/vacation-rentals/i18n";
import { doubleBookings, unitStatus, viennaCap, type Occupancy } from "@/lib/vacation-rentals/portfolio";
import { loadPortfolio, type VrFeed, type VrProperty, type VrUnit } from "@/server/vacation-rentals/portfolio";
import {
  addIcalFeed,
  assignApartment,
  createIcalExport,
  deleteVacationProperty,
  removeIcalFeed,
  saveVacationProperty,
  setVacationRentalsModule,
  syncIcalFeeds,
} from "@/server/actions/vacation-rentals";

const input = "h-10 w-full rounded-xl border bg-white px-3 text-sm";
const button = "inline-flex h-10 items-center justify-center rounded-xl bg-primary px-4 text-sm font-medium text-primary-foreground";
const secondary = "inline-flex h-9 items-center justify-center rounded-xl border bg-white px-3 text-sm";

export default async function ApartmentsPage({ searchParams }: { searchParams?: Promise<Record<string, string | string[] | undefined>> }) {
  const language = await getAppLanguage();
  const t = getVacationRentalStrings(language);
  const locale = language === "tr" ? "tr-TR" : language === "en" ? "en-GB" : "de-AT";
  const user = await requireUser();
  const membership = await getCurrentMembership(user.id);
  if (!membership) return <NoHotelState />;
  const hotel = membership.hotel;
  const canManage = ["owner", "manager"].includes(membership.role);
  const canSync = canManage || membership.role === "front_office";
  const params = (await searchParams) ?? {};
  const message = typeof params.message === "string" ? params.message : null;
  const error = typeof params.error === "string" ? params.error : null;
  const enabled = vacationRentalsEnabled(hotel.settings);

  const header = (
    <header className="rounded-2xl border bg-card p-4 sm:p-5">
      <p className="text-xs font-semibold uppercase tracking-[0.22em] text-blue-700">{t.eyebrow}</p>
      <h1 className="text-2xl font-semibold sm:text-3xl">{t.title}</h1>
      <p className="mt-1 max-w-3xl text-sm text-muted-foreground">{t.subtitle}</p>
    </header>
  );
  const notices = (
    <>
      {message ? <p className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{message}</p> : null}
      {error ? <p className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{translateActionMessage(error, language)}</p> : null}
    </>
  );

  if (!enabled) {
    return (
      <div className="space-y-4">
        {header}
        {notices}
        <section className="rounded-2xl border bg-white p-4">
          <h2 className="font-semibold">{t.enableTitle}</h2>
          <p className="mt-1 text-sm text-muted-foreground">{t.enableBody}</p>
          {canManage ? (
            <form action={setVacationRentalsModule} className="mt-3">
              <input type="hidden" name="enabled" value="1" />
              <button className={button}>{t.enable}</button>
            </form>
          ) : (
            <p className="mt-3 text-sm text-amber-800">{t.forbidden}</p>
          )}
        </section>
      </div>
    );
  }

  const today = hotelToday(hotel.timezone);
  const year = Number(today.slice(0, 4));
  const supabase = await createClient();
  const [data, members] = await Promise.all([loadPortfolio(supabase, hotel.id, today), canManage ? loadMemberDirectory(supabase, hotel.id) : Promise.resolve([])]);
  const requestHeaders = await headers();
  const origin =
    process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/$/, "") ??
    `${requestHeaders.get("x-forwarded-proto") ?? "https"}://${requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host") ?? "app.fures.tech"}`;
  const occByRoom = new Map<string, Occupancy[]>();
  for (const o of data.occupancy) occByRoom.set(o.roomId, [...(occByRoom.get(o.roomId) ?? []), o]);
  const conflicts = doubleBookings(data.occupancy, today);
  const unitNumber = new Map(data.units.map((u) => [u.id, u.number]));
  const tt = getTurnoverStrings(language);
  const cleanerLabels = { defaultCleaner: tt.defaultCleaner, cleaningContact: tt.cleaningContact, cleaningEmail: tt.cleaningEmail, none: tt.none, revealHours: getCheckinAdminStrings(language).revealHours, depositAmount: getCheckinAdminStrings(language).depositAmount, depositBeforeCode: getCheckinAdminStrings(language).depositBeforeCode, autoDays: getCheckinAdminStrings(language).autoDays, ownerAuto: getCheckinAdminStrings(language).ownerAuto, roles: getAccountStrings(language).roles as Record<string, string> };
  const unassigned = data.units.filter((u) => !u.propertyId || !data.properties.some((p) => p.id === u.propertyId));

  const unitCard = (unit: VrUnit, property: VrProperty | null) => (
    <UnitCard
      key={unit.id}
      t={t}
      unit={unit}
      property={property}
      properties={data.properties}
      items={occByRoom.get(unit.id) ?? []}
      today={today}
      locale={locale}
      feeds={data.feeds.filter((f) => f.room_id === unit.id)}
      exportUrl={data.exportTokens.has(unit.id) ? `${origin}/api/ical/${data.exportTokens.get(unit.id)}.ics` : null}
      canManage={canManage}
      canSync={canSync}
    />
  );

  return (
    <div className="space-y-4">
      {header}
      <VrTabs tabs={vacationRentalTabs(language)} active="/apartments" />
      {notices}

      <section className={`rounded-2xl border p-3 text-sm ${conflicts.length ? "border-red-200 bg-red-50 text-red-800" : "border-emerald-200 bg-emerald-50 text-emerald-800"}`}>
        {conflicts.length ? (
          <ul className="space-y-1">
            {conflicts.map((c) => (
              <li key={`${c.a.id}-${c.b.id}`}>
                ⚠ {t.doubleBooking.replace("{room}", unitNumber.get(c.roomId) ?? "—").replace("{date}", c.firstNight).replace("{a}", c.a.label).replace("{b}", c.b.label)}
              </li>
            ))}
          </ul>
        ) : (
          t.noDoubleBookings
        )}
      </section>

      {canSync && data.feeds.length ? (
        <div className="flex flex-wrap items-center gap-2">
          <form action={syncIcalFeeds}>
            <button className={secondary}>{t.syncAll}</button>
          </form>
          <p className="text-xs text-muted-foreground">{t.autoSync}</p>
        </div>
      ) : null}

      {!data.properties.length ? <p className="rounded-xl border bg-white p-3 text-sm text-muted-foreground">{t.noProperties}</p> : null}

      {data.properties.map((property) => {
        const units = data.units.filter((u) => u.propertyId === property.id);
        const vienna = property.vienna_day_cap ? units.map((u) => ({ unit: u, cap: viennaCap(occByRoom.get(u.id) ?? [], year) })) : [];
        return (
          <section key={property.id} className="space-y-3 rounded-2xl border bg-card p-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h2 className="text-lg font-semibold">{property.name}</h2>
                <p className="text-sm text-muted-foreground">
                  {[property.address_line, [property.zip, property.city].filter(Boolean).join(" "), property.municipality && property.municipality !== property.city ? property.municipality : null]
                    .filter(Boolean)
                    .join(", ") || "—"}
                </p>
                {property.registration_number ? (
                  <p className="text-xs text-muted-foreground">{t.fields.registration}: {property.registration_number}</p>
                ) : (
                  <p className="text-xs font-medium text-amber-800">⚠ {t.regMissing}</p>
                )}
                {vienna.map(({ unit, cap }) => (
                  <p key={unit.id} className={`text-xs ${cap.level === "over" ? "font-semibold text-red-700" : cap.level === "warn" ? "text-amber-800" : "text-muted-foreground"}`}>
                    {unit.number}: {t.viennaUsed.replace("{year}", String(year)).replace("{used}", String(cap.used)).replace("{limit}", String(cap.limit))}
                    {cap.level === "over" ? ` — ${t.viennaOver}` : ""}
                  </p>
                ))}
              </div>
              {canManage ? (
                <details className="w-full sm:w-auto">
                  <summary className="cursor-pointer text-sm text-blue-700">{t.editProperty}</summary>
                  <div className="mt-2 rounded-xl border bg-white p-3">
                    <PropertyForm t={t} property={property} members={members} cleanerLabels={cleanerLabels} />
                    <form action={deleteVacationProperty} className="mt-2">
                      <input type="hidden" name="id" value={property.id} />
                      <ConfirmSubmit message={t.deleteConfirm} className="text-sm text-red-700 underline">{t.delete}</ConfirmSubmit>
                    </form>
                  </div>
                </details>
              ) : null}
            </div>
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">{units.map((u) => unitCard(u, property))}</div>
          </section>
        );
      })}

      {unassigned.length ? (
        <section className="space-y-3 rounded-2xl border border-dashed bg-white p-4">
          <h2 className="font-semibold">{t.unassigned}</h2>
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">{unassigned.map((u) => unitCard(u, null))}</div>
        </section>
      ) : null}

      {canManage ? (
        <details className="rounded-2xl border bg-white p-4" open={!data.properties.length}>
          <summary className="cursor-pointer font-semibold">{t.newProperty}</summary>
          <div className="mt-3">
            <PropertyForm t={t} property={null} members={members} cleanerLabels={cleanerLabels} />
          </div>
        </details>
      ) : null}

      {canManage ? (
        <form action={setVacationRentalsModule}>
          <input type="hidden" name="enabled" value="0" />
          <button className="text-xs text-muted-foreground underline">{t.disable}</button>
        </form>
      ) : null}
    </div>
  );
}

function UnitCard({
  t, unit, property, properties, items, today, locale, feeds, exportUrl, canManage, canSync,
}: {
  t: VacationRentalStrings;
  unit: VrUnit;
  property: VrProperty | null;
  properties: VrProperty[];
  items: Occupancy[];
  today: string;
  locale: string;
  feeds: VrFeed[];
  exportUrl: string | null;
  canManage: boolean;
  canSync: boolean;
}) {
  const status = unitStatus(items, today);
  const pct = Math.round(status.occupancy30 * 100);
  const date = (d: string) => new Intl.DateTimeFormat(locale, { day: "2-digit", month: "2-digit", timeZone: "UTC" }).format(new Date(`${d}T00:00:00Z`));
  return (
    <article className="min-w-0 space-y-2 rounded-xl border bg-white p-3 text-sm">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-semibold">{unit.number}</p>
          {unit.categoryName ? <p className="text-xs text-muted-foreground">{unit.categoryName}</p> : null}
        </div>
        <span className={`rounded-full px-2 py-0.5 text-xs ${status.current ? "bg-blue-100 text-blue-800" : "bg-emerald-100 text-emerald-800"}`}>
          {status.current ? (status.arrivalToday ? t.arrivesToday : t.current) : t.vacant}
        </span>
      </div>
      {status.current ? <p className="truncate text-xs">{status.current.label} · {date(status.current.start)}–{date(status.current.end)}</p> : null}
      <dl className="grid grid-cols-2 gap-1 text-xs">
        <dt className="text-muted-foreground">{t.nextArrival}</dt>
        <dd className="truncate">{status.nextArrival ? `${date(status.nextArrival.start)} · ${status.nextArrival.label}` : "—"}</dd>
        <dt className="text-muted-foreground">{t.nextDeparture}</dt>
        <dd>{status.nextDeparture ? date(status.nextDeparture) : "—"}</dd>
        <dt className="text-muted-foreground">{t.occupancy30}</dt>
        <dd>
          <span className="inline-block h-2 w-16 overflow-hidden rounded bg-slate-100 align-middle">
            <span className="block h-2 bg-blue-600" style={{ width: `${pct}%` }} />
          </span>{" "}
          {pct}%
        </dd>
      </dl>
      {property?.cleaning_fee_cents ? <p className="text-xs text-muted-foreground">{t.fields.cleaningFee}: {formatMoneyCents(property.cleaning_fee_cents, "EUR", locale)}</p> : null}

      <details className="rounded-lg border p-2">
        <summary className="cursor-pointer text-xs font-medium">{t.channels} ({feeds.length})</summary>
        <div className="mt-2 space-y-2">
          <div>
            <p className="text-xs text-muted-foreground">{t.exportLink}</p>
            {exportUrl ? (
              <input readOnly value={exportUrl} className="mt-1 h-9 w-full rounded-lg border bg-slate-50 px-2 font-mono text-[11px]" />
            ) : canManage ? (
              <form action={createIcalExport} className="mt-1">
                <input type="hidden" name="unit_room_id" value={unit.id} />
                <button className={secondary}>{t.createExport}</button>
              </form>
            ) : (
              <p className="text-xs">—</p>
            )}
          </div>
          {feeds.length ? (
            <ul className="space-y-1">
              {feeds.map((feed) => (
                <li key={feed.id} className="rounded-lg bg-slate-50 p-2 text-xs">
                  <p className="font-medium">{feed.label}</p>
                  <p className="truncate text-muted-foreground">{feed.url}</p>
                  <p className={feed.last_status === "error" ? "text-red-700" : "text-muted-foreground"}>
                    {t.lastSync}: {feed.last_synced_at ? new Date(feed.last_synced_at).toLocaleString(locale, { timeZone: "Europe/Vienna" }) : t.never}
                    {feed.last_status === "ok" ? ` · ${t.syncOk.replace("{n}", String(feed.last_event_count ?? 0))}` : ""}
                    {feed.last_status === "error" ? ` · ${t.syncError.replace("{e}", feed.last_error ?? "")}` : ""}
                  </p>
                  {canSync ? (
                    <div className="mt-1 flex gap-2">
                      <form action={syncIcalFeeds}>
                        <input type="hidden" name="feed_id" value={feed.id} />
                        <button className="text-blue-700 underline">{t.syncNow}</button>
                      </form>
                      <form action={removeIcalFeed}>
                        <input type="hidden" name="feed_id" value={feed.id} />
                        <button className="text-red-700 underline">{t.removeFeed}</button>
                      </form>
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : null}
          {canSync ? (
            <form action={addIcalFeed} className="grid gap-1">
              <input type="hidden" name="unit_room_id" value={unit.id} />
              <input name="label" placeholder={`${t.feedLabel} (Airbnb, Booking.com…)`} className={input} maxLength={60} />
              <input name="url" type="url" required placeholder={t.feedUrl} className={input} />
              <button className={secondary}>{t.addFeed}</button>
            </form>
          ) : null}
        </div>
      </details>

      {canManage && properties.length ? (
        <form action={assignApartment} className="flex gap-1">
          <input type="hidden" name="unit_room_id" value={unit.id} />
          <select name="property_id" defaultValue={property?.id ?? ""} className="h-9 min-w-0 flex-1 rounded-lg border bg-white px-2 text-xs" aria-label={t.assignUnit}>
            <option value="">{t.unassign}</option>
            {properties.map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>
          <button className={secondary}>{t.save}</button>
        </form>
      ) : null}
    </article>
  );
}

function PropertyForm({
  t, property, members, cleanerLabels,
}: {
  t: VacationRentalStrings;
  property: VrProperty | null;
  members: MemberDirectoryEntry[];
  cleanerLabels: { defaultCleaner: string; cleaningContact: string; cleaningEmail: string; none: string; revealHours: string; depositAmount: string; depositBeforeCode: string; autoDays: string; ownerAuto: string; roles: Record<string, string> };
}) {
  const f = t.fields;
  const money = (c: number | null) => (c == null ? "" : (c / 100).toFixed(2));
  const field = (name: string, label: string, value: string | null | undefined, extra: Record<string, unknown> = {}) => (
    <label className="grid gap-1 text-xs text-muted-foreground">
      {label}
      <input name={name} defaultValue={value ?? ""} className={`${input} text-foreground`} {...extra} />
    </label>
  );
  return (
    <form action={saveVacationProperty} className="grid gap-2 sm:grid-cols-2">
      {property ? <input type="hidden" name="id" value={property.id} /> : null}
      {field("name", f.name, property?.name, { required: true, maxLength: 160 })}
      {field("registration_number", f.registration, property?.registration_number)}
      {field("address_line", f.address, property?.address_line)}
      <div className="grid grid-cols-2 gap-2">
        {field("zip", f.zip, property?.zip)}
        {field("city", f.city, property?.city)}
      </div>
      {field("municipality", f.municipality, property?.municipality)}
      {field("country", f.country, property?.country ?? "AT", { maxLength: 2 })}
      <label className="grid gap-1 text-xs text-muted-foreground">
        {t.cityTaxMode}
        <select name="city_tax_mode" defaultValue={property?.city_tax_mode ?? "per_person_night"} className={`${input} text-foreground`}>
          {Object.entries(t.cityTaxModes).map(([value, label]) => (
            <option key={value} value={value}>{label}</option>
          ))}
        </select>
      </label>
      <div className="grid grid-cols-2 gap-2">
        {field("city_tax", f.cityTax, money(property?.city_tax_cents ?? null), { inputMode: "decimal" })}
        {field("city_tax_percent", t.cityTaxPercent, property?.city_tax_percent == null ? "" : String(property.city_tax_percent), { inputMode: "decimal" })}
      </div>
      <p className="text-[11px] text-muted-foreground sm:col-span-2">{t.cityTaxHint}</p>
      {field("cleaning_fee", f.cleaningFee, money(property?.cleaning_fee_cents ?? null), { inputMode: "decimal" })}
      <div className="grid grid-cols-2 gap-2">
        {field("check_in_time", f.checkIn, property?.check_in_time, { placeholder: "15:00" })}
        {field("check_out_time", f.checkOut, property?.check_out_time, { placeholder: "10:00" })}
      </div>
      {field("access_code", f.accessCode, property?.access_code, { autoComplete: "off" })}
      <label className="grid gap-1 text-xs text-muted-foreground">
        {cleanerLabels.defaultCleaner}
        <select name="cleaner_user_id" defaultValue={property?.cleaner_user_id ?? ""} className={`${input} text-foreground`}>
          <option value="">{cleanerLabels.none}</option>
          {members.map((m) => (
            <option key={m.user_id} value={m.user_id}>{m.email || m.user_id} ({cleanerLabels.roles[m.role] ?? m.role})</option>
          ))}
        </select>
      </label>
      {field("cleaning_contact", cleanerLabels.cleaningContact, property?.cleaning_contact)}
      {field("cleaning_email", cleanerLabels.cleaningEmail, property?.cleaning_email, { type: "email" })}
      {field("code_reveal_hours", cleanerLabels.revealHours, String(property?.code_reveal_hours ?? 24), { type: "number", min: 0, max: 168 })}
      {field("deposit", cleanerLabels.depositAmount, money(property?.deposit_cents ?? null), { inputMode: "decimal" })}
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="deposit_before_code" defaultChecked={property?.deposit_before_code ?? false} /> {cleanerLabels.depositBeforeCode}
      </label>
      {field("auto_checkin_days", cleanerLabels.autoDays, property?.auto_checkin_days == null ? "" : String(property.auto_checkin_days), { type: "number", min: 0, max: 30 })}
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="owner_statement_auto" defaultChecked={property?.owner_statement_auto ?? false} /> {cleanerLabels.ownerAuto}
      </label>
      <div className="grid grid-cols-2 gap-2">
        {field("wifi_name", f.wifiName, property?.wifi_name)}
        {field("wifi_password", f.wifiPassword, property?.wifi_password, { autoComplete: "off" })}
      </div>
      {field("owner_name", f.ownerName, property?.owner_name)}
      {field("owner_email", f.ownerEmail, property?.owner_email, { type: "email" })}
      {field("owner_iban", f.ownerIban, property?.owner_iban)}
      {field("commission_percent", f.commission, property?.commission_percent == null ? "" : String(property.commission_percent), { inputMode: "decimal" })}
      <label className="grid gap-1 text-xs text-muted-foreground sm:col-span-2">
        {f.arrival}
        <textarea name="arrival_instructions" defaultValue={property?.arrival_instructions ?? ""} rows={3} className="rounded-xl border bg-white p-2 text-sm text-foreground" />
      </label>
      <label className="grid gap-1 text-xs text-muted-foreground sm:col-span-2">
        {f.notes}
        <textarea name="notes" defaultValue={property?.notes ?? ""} rows={2} className="rounded-xl border bg-white p-2 text-sm text-foreground" />
      </label>
      <label className="flex items-center gap-2 text-sm sm:col-span-2">
        <input type="checkbox" name="vienna_day_cap" defaultChecked={property?.vienna_day_cap ?? false} /> {f.viennaCap}
      </label>
      <div className="sm:col-span-2">
        <button className={button}>{t.save}</button>
      </div>
    </form>
  );
}
