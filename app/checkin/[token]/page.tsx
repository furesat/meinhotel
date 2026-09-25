import type { Metadata } from "next";
import Link from "next/link";
import { createServiceClient } from "@/lib/supabase/service";
import { hotelToday } from "@/lib/front-office/metrics";
import { formatMoneyCents } from "@/lib/invoices/money";
import { depositReference, depositState } from "@/lib/vacation-rentals/deposit";
import { accessCodeGate, CHECKIN_DOCUMENT_TYPES, checkinFieldsFor, registrationComplete, type CheckinField } from "@/lib/vacation-rentals/self-checkin";
import { getSelfCheckinStrings, resolveCheckinLanguage, type CheckinLanguage, type SelfCheckinStrings } from "@/lib/vacation-rentals/self-checkin-i18n";
import { submitSelfCheckin } from "@/server/actions/self-checkin";
import { loadCheckinContext, markCheckinViewed, type CheckinCard } from "@/server/vacation-rentals/self-checkin";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Check-in", robots: { index: false, follow: false } };

const input = "h-11 w-full rounded-xl border bg-white px-3 text-base";

// Public guest page behind a secret per-reservation link: stay details, the
// Austrian registration sheet for every occupant, and the door code once the
// sheet is complete and the arrival is near.
export default async function SelfCheckinPage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { token } = await params;
  const query = await searchParams;
  const requested = typeof query.lang === "string" ? query.lang : null;
  const service = createServiceClient();
  const ctx = service ? await loadCheckinContext(service, token) : null;
  const lang = resolveCheckinLanguage(requested, ctx?.hotel.default_language);
  const t = getSelfCheckinStrings(lang);
  const notice = typeof query.notice === "string" ? query.notice : null;
  const error = typeof query.error === "string" ? query.error : null;

  if (!service || !ctx) {
    return (
      <Shell>
        <p className="rounded-2xl border bg-white p-5 text-center">{service ? t.invalid : t.unavailable}</p>
      </Shell>
    );
  }
  await markCheckinViewed(service, ctx.linkId);

  const locale = lang === "tr" ? "tr-TR" : lang === "en" ? "en-GB" : "de-AT";
  const p = ctx.property ?? {};
  const checkInTime = (p.check_in_time as string | null) || ctx.hotel.checkin_time?.slice(0, 5) || "15:00";
  const checkOutTime = (p.check_out_time as string | null) || "10:00";
  const nights = Math.round((Date.parse(ctx.reservation.check_out) - Date.parse(ctx.reservation.check_in)) / 86_400_000);
  const date = (d: string) => new Intl.DateTimeFormat(locale, { weekday: "short", day: "2-digit", month: "2-digit", year: "numeric", timeZone: "UTC" }).format(new Date(`${d}T00:00:00Z`));
  const deposit = depositState(typeof p.deposit_cents === "number" ? p.deposit_cents : null, ctx.deposit);
  const money = (c: number) => formatMoneyCents(c, ctx.hotel.currency ?? "EUR", locale);
  const gate = accessCodeGate({
    now: new Date(),
    arrivalDate: ctx.reservation.check_in,
    departureDate: ctx.reservation.check_out,
    checkInTime,
    timeZone: ctx.hotel.timezone,
    revealHours: typeof p.code_reveal_hours === "number" ? p.code_reveal_hours : 24,
    reservationStatus: ctx.reservation.status,
    cards: ctx.cards,
    hasCode: Boolean(p.access_code),
    depositDue: Boolean(p.deposit_before_code) && deposit.kind === "due",
  });
  const complete = registrationComplete(ctx.cards);
  const address = [p.address_line, [p.zip, p.city].filter(Boolean).join(" ")].filter(Boolean).join(", ");
  const today = hotelToday(ctx.hotel.timezone);
  const locked =
    gate.visible
      ? null
      : gate.reason === "too_early" && gate.revealAt
        ? t.codeLocked.too_early
            .replace("{date}", new Intl.DateTimeFormat(locale, { day: "2-digit", month: "2-digit", timeZone: ctx.hotel.timezone }).format(gate.revealAt))
            .replace("{time}", new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit", timeZone: ctx.hotel.timezone }).format(gate.revealAt))
        : t.codeLocked[gate.reason];

  return (
    <Shell lang={lang} token={token} t={t}>
      <header className="rounded-2xl border bg-white p-5">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-blue-700">{ctx.hotel.name}</p>
        <h1 className="mt-1 text-2xl font-semibold">{ctx.reservation.guestName ? t.hello.replace("{name}", ctx.reservation.guestName) : t.title}</h1>
        <dl className="mt-3 grid grid-cols-[auto,1fr] gap-x-3 gap-y-1 text-sm">
          <dt className="text-slate-500">{t.stay}</dt>
          <dd>
            {date(ctx.reservation.check_in)} – {date(ctx.reservation.check_out)} · {t.nights.replace("{n}", String(nights))}
          </dd>
          <dt className="text-slate-500">{t.apartment}</dt>
          <dd>{[p.name, ctx.unitNumber].filter(Boolean).join(" · ") || "—"}</dd>
          {address ? (
            <>
              <dt className="text-slate-500">{t.address}</dt>
              <dd>
                <a className="text-blue-700 underline" href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`} target="_blank" rel="noreferrer">
                  {address}
                </a>
              </dd>
            </>
          ) : null}
          <dt className="text-slate-500">⏱</dt>
          <dd>
            {t.arrivalFrom.replace("{time}", checkInTime)} · {t.departureUntil.replace("{time}", checkOutTime)}
          </dd>
          {p.registration_number ? (
            <>
              <dt className="text-slate-500">{t.registrationNumber}</dt>
              <dd className="font-mono text-xs">{p.registration_number}</dd>
            </>
          ) : null}
        </dl>
      </header>

      {notice ? <p className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p> : null}
      {error ? <p className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</p> : null}

      <section className={`rounded-2xl border p-5 ${gate.visible ? "border-emerald-300 bg-emerald-50" : "bg-white"}`}>
        <h2 className="text-lg font-semibold">{t.codeTitle}</h2>
        {gate.visible ? (
          <>
            <p className="mt-2 text-sm text-slate-600">{t.code}</p>
            <p className="mt-1 font-mono text-4xl font-bold tracking-widest">{p.access_code}</p>
            {p.wifi_name ? (
              <p className="mt-3 text-sm">
                {t.wifi}: <span className="font-medium">{p.wifi_name}</span>
                {p.wifi_password ? (
                  <>
                    {" "}· {t.password}: <span className="font-mono font-medium">{p.wifi_password}</span>
                  </>
                ) : null}
              </p>
            ) : null}
          </>
        ) : (
          <p className="mt-2 text-sm text-slate-600">🔒 {locked}</p>
        )}
        {p.arrival_instructions && (gate.visible || gate.reason === "no_code") ? (
          <div className="mt-3 rounded-xl bg-white/70 p-3 text-sm">
            <p className="font-medium">{t.instructions}</p>
            <p className="mt-1 whitespace-pre-line">{p.arrival_instructions}</p>
          </div>
        ) : null}
      </section>

      {deposit.kind !== "none" ? (
        <section className="rounded-2xl border bg-white p-5 text-sm">
          <h2 className="text-lg font-semibold">{t.deposit}</h2>
          {deposit.kind === "due" ? (
            <>
              <p className="mt-2">{t.depositDue.replace("{amount}", money(deposit.amountCents))}</p>
              {ctx.hotel.iban ? (
                <p className="mt-1 font-mono text-xs">{t.depositTransfer.replace("{iban}", ctx.hotel.iban).replace("{ref}", depositReference(ctx.reservation.id))}</p>
              ) : null}
            </>
          ) : deposit.kind === "held" ? (
            <p className="mt-2">{t.depositHeld.replace("{amount}", money(deposit.heldCents))}</p>
          ) : (
            <p className="mt-2">{t.depositSettled.replace("{refund}", money(deposit.refundedCents))}</p>
          )}
        </section>
      ) : null}

      {!complete ? (
        <section className="rounded-2xl border bg-white p-5">
          <h2 className="text-lg font-semibold">{t.sheetTitle}</h2>
          <p className="mt-1 text-sm text-slate-600">{t.sheetHint}</p>
          {ctx.cards.length ? (
            <form action={submitSelfCheckin} className="mt-4 space-y-4">
              <input type="hidden" name="token" value={token} />
              <input type="hidden" name="lang" value={lang} />
              {ctx.cards.map((card, index) => (
                <CardFields key={card.id} t={t} card={card} index={index} today={today} />
              ))}
              <label className="flex items-start gap-3 text-sm">
                <input type="checkbox" name="consent" required className="mt-1 h-5 w-5" />
                <span>{t.consent}</span>
              </label>
              <button className="h-12 w-full rounded-xl bg-blue-700 text-base font-semibold text-white">{t.submit}</button>
            </form>
          ) : (
            <p className="mt-3 text-sm text-amber-800">{t.noCards}</p>
          )}
        </section>
      ) : null}

      {ctx.hotel.contact_phone || ctx.hotel.contact_email ? (
        <footer className="rounded-2xl border bg-white p-4 text-sm">
          <p className="font-medium">{t.contact}</p>
          {ctx.hotel.contact_phone ? (
            <p>
              <a className="text-blue-700 underline" href={`tel:${ctx.hotel.contact_phone.replace(/\s+/g, "")}`}>{ctx.hotel.contact_phone}</a>
            </p>
          ) : null}
          {ctx.hotel.contact_email ? (
            <p>
              <a className="text-blue-700 underline" href={`mailto:${ctx.hotel.contact_email}`}>{ctx.hotel.contact_email}</a>
            </p>
          ) : null}
        </footer>
      ) : null}
    </Shell>
  );
}

function CardFields({ t, card, index, today }: { t: SelfCheckinStrings; card: CheckinCard; index: number; today: string }) {
  const done = card.completion_status === "COMPLETED" || card.completion_status === "VERIFIED";
  const heading = `${t.person.replace("{n}", String(index + 1))}${card.role === "PRIMARY" || card.role === "PAYER" ? ` · ${t.mainGuest}` : ["CHILD", "INFANT", "TEEN"].includes(card.role) ? ` · ${t.child}` : ""}`;
  if (done) {
    return (
      <fieldset className="rounded-xl border border-emerald-200 bg-emerald-50 p-3">
        <legend className="px-1 text-sm font-semibold">{heading}</legend>
        <p className="text-sm">
          {[card.legal_first_name, card.legal_last_name].filter(Boolean).join(" ")} — {t.done}
        </p>
      </fieldset>
    );
  }
  const fields = checkinFieldsFor(card.role);
  const name = (f: CheckinField) => `card:${card.id}:${f}`;
  // Only names are pre-filled: a leaked link must not reveal birth dates or document numbers.
  const prefill = (f: CheckinField) => (f === "legal_first_name" ? card.legal_first_name ?? "" : f === "legal_last_name" ? card.legal_last_name ?? "" : "");
  return (
    <fieldset className="grid gap-3 rounded-xl border p-3 sm:grid-cols-2">
      <legend className="px-1 text-sm font-semibold">{heading}</legend>
      {fields.map((f) => (
        <label key={f} className={`grid gap-1 text-sm ${f === "address_line" || f === "document_issued_by" ? "sm:col-span-2" : ""}`}>
          <span className="text-slate-600">{t.fields[f]}</span>
          {f === "document_type" ? (
            <select name={name(f)} defaultValue="" className={input}>
              <option value="">—</option>
              {CHECKIN_DOCUMENT_TYPES.map((d) => (
                <option key={d} value={d}>{t.documentTypes[d]}</option>
              ))}
            </select>
          ) : (
            <input
              name={name(f)}
              defaultValue={prefill(f)}
              type={f === "birth_date" || f === "document_issue_date" ? "date" : "text"}
              max={f === "birth_date" || f === "document_issue_date" ? today : undefined}
              autoComplete={f === "legal_first_name" ? "given-name" : f === "legal_last_name" ? "family-name" : f === "zip" ? "postal-code" : f === "address_line" ? "street-address" : f === "birth_date" ? "bday" : "off"}
              className={input}
            />
          )}
        </label>
      ))}
      {fields.includes("document_type") ? <p className="text-xs text-slate-500 sm:col-span-2">{t.docHint}</p> : null}
    </fieldset>
  );
}

function Shell({ children, lang, token, t }: { children: React.ReactNode; lang?: CheckinLanguage; token?: string; t?: SelfCheckinStrings }) {
  return (
    <main className="min-h-screen bg-slate-50 px-4 py-6 text-slate-900">
      <div className="mx-auto max-w-xl space-y-4">
        {token && t ? (
          <nav className="flex justify-end gap-2 text-sm" aria-label={t.language}>
            {(["de", "en", "tr"] as const).map((l) => (
              <Link key={l} href={`/checkin/${token}?lang=${l}`} className={`rounded-full border px-3 py-1 ${l === lang ? "bg-slate-900 text-white" : "bg-white"}`}>
                {l.toUpperCase()}
              </Link>
            ))}
          </nav>
        ) : null}
        {children}
      </div>
    </main>
  );
}
