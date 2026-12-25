import { formatHotelDateRange } from "@/lib/dates/format";
import { getCountryName } from "@/lib/countries";
import Link from "next/link";
import { localizeHotelTerm } from "@/lib/website/marketing-terms";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { websitePageContext } from "@/server/website/page-context";
import { loadWebsiteBooking } from "@/server/website/service";
import { PrintButton } from "@/components/website/print-button";
import { EmptyState, Section } from "@/components/website/ui";
import { configText } from "@/lib/website/config";
import { formatText } from "@/lib/website/i18n";
import { formatMoneyCents } from "@/lib/invoices/money";
import { websiteIntlTag } from "@/lib/website/locale";
import { isPaymentMode } from "@/lib/website/payment";
import { WEBSITE_ROUTES } from "@/lib/website/urls";

type Params = { tenant: string; locale: string; token: string };

// A confirmation is private: never indexed, never cached.
export const metadata: Metadata = { robots: { index: false, follow: false } };

export default async function WebsiteBookingConfirmationPage({ params, searchParams }: { params: Promise<Params>; searchParams: Promise<{ mail?: string }> }) {
  const { tenant, locale, token } = await params;
  // Set by the wizard only when the confirmation e-mail really went out.
  const mailSent = (await searchParams).mail === "sent";
  const ctx = await websitePageContext(tenant, locale, WEBSITE_ROUTES.booking(token));
  if (!ctx) notFound();
  const { config } = ctx.tenant;
  const dict = ctx.dict;

  // Scoped to THIS tenant's hotel id: a token from another hotel resolves to
  // nothing, so a leaked token can never be replayed against another tenant.
  const booking = await loadWebsiteBooking(config.hotelId, token);
  if (!booking) {
    return (
      <div className="mx-auto w-full max-w-3xl px-5 py-20 sm:px-8">
        <EmptyState title={dict.errors.bookingNotFound} hint={[config.contact.phone, config.contact.email].filter(Boolean).join(" · ") || undefined} />
        <div className="mt-6">
          <Link href={ctx.nav.homeHref} className="text-sm font-semibold text-[var(--w-primary)] underline-offset-4 hover:underline">
            {dict.confirmation.backToSite}
          </Link>
        </div>
      </div>
    );
  }

  const money = (cents: number) => formatMoneyCents(cents, booking.currency, websiteIntlTag(ctx.locale));
  const confirmed = booking.status === "confirmed";
  const paymentLabel = isPaymentMode(booking.paymentMode) ? dict.booking.paymentModes[booking.paymentMode] : booking.paymentMode;
  const cancellation = configText(config.policies.cancellation, ctx.locale, config);

  return (
    <Section tone="surface">
      <div className="mx-auto max-w-3xl">
        <div className="rounded-2xl border border-slate-200 bg-white p-6 sm:p-8">
          <p className="text-xs font-semibold uppercase tracking-[0.25em] text-[var(--w-accent)]">{config.name}</p>
          <h1 className="website-heading mt-3 text-3xl">{confirmed ? dict.confirmation.title : dict.confirmation.pendingTitle}</h1>
          <p className="mt-2 text-sm text-slate-600">{confirmed ? dict.confirmation.subtitle : dict.confirmation.pendingSubtitle}</p>

          <div className="mt-6 flex flex-wrap items-center gap-4 rounded-xl bg-[var(--w-surface)] p-4">
            <div>
              <p className="text-xs uppercase tracking-[0.18em] text-slate-500">{dict.confirmation.reference}</p>
              <p className="text-2xl font-semibold tracking-[0.12em] text-[var(--w-primary)]">{booking.reference}</p>
            </div>
            <div className="ml-auto text-right">
              <p className="text-xs uppercase tracking-[0.18em] text-slate-500">{dict.confirmation.status}</p>
              <p className="font-semibold">{confirmed ? dict.confirmation.statusConfirmed : dict.confirmation.statusPending}</p>
            </div>
          </div>

          <dl className="mt-8 grid gap-5 sm:grid-cols-2">
            <div>
              <dt className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-500">{dict.confirmation.guest}</dt>
              <dd className="mt-1 text-sm text-slate-700">
                {booking.guestFirstName} {booking.guestLastName}
                <br />
                {booking.guestEmail}
                <br />
                {booking.guestPhone}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-500">{dict.confirmation.stay}</dt>
              <dd className="mt-1 text-sm text-slate-700">
                {formatHotelDateRange(booking.checkIn, booking.checkOut, ctx.locale)}
                <br />
                {booking.nights} {booking.nights === 1 ? dict.common.night : dict.common.nights} · {booking.rooms} {dict.common.rooms}
                <br />
                {booking.adults} {dict.common.adults}
                {booking.childAges.length ? ` · ${booking.childAges.length} ${dict.common.children}` : ""}
              </dd>
            </div>
          </dl>

          <div className="mt-8 border-t border-slate-200 pt-6">
            <h2 className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-500">{dict.confirmation.room}</h2>
            <ul className="mt-2 space-y-2 text-sm">
              {booking.roomLines.map((line, index) => (
                <li key={index} className="flex items-start justify-between gap-4">
                  <span className="text-slate-700">
                    {localizeHotelTerm(line.roomLabel, ctx.locale)}
                    {line.rateLabel ? <span className="block text-xs text-slate-500">{localizeHotelTerm(line.rateLabel, ctx.locale)}</span> : null}
                  </span>
                  <span className="font-medium">{money(line.totalCents)}</span>
                </li>
              ))}
            </ul>

            {booking.extraLines.length ? (
              <>
                <h2 className="mt-6 text-xs font-semibold uppercase tracking-[0.18em] text-slate-500">{dict.confirmation.extras}</h2>
                <ul className="mt-2 space-y-2 text-sm">
                  {booking.extraLines.map((line, index) => (
                    <li key={index} className="flex items-center justify-between gap-4">
                      <span className="text-slate-700">
                        {line.label} ×{line.quantity}
                      </span>
                      <span className="font-medium">{money(line.totalCents)}</span>
                    </li>
                  ))}
                </ul>
              </>
            ) : null}

            <div className="mt-6 flex items-baseline justify-between border-t border-slate-200 pt-4">
              <span className="text-sm font-semibold uppercase tracking-[0.12em] text-slate-600">{dict.confirmation.total}</span>
              <span className="text-2xl font-semibold text-[var(--w-primary)]">{money(booking.totalCents)}</span>
            </div>
            <p className="mt-1 text-right text-xs text-slate-500">{dict.common.taxesIncluded}</p>

            <div className="mt-4 flex items-center justify-between text-sm">
              <span className="text-slate-600">{dict.confirmation.paymentStatus}</span>
              <span className="font-medium">{paymentLabel}</span>
            </div>
          </div>

          {cancellation ? (
            <div className="mt-8 rounded-xl bg-slate-50 p-4 text-xs leading-relaxed text-slate-600">
              <p className="font-semibold text-slate-700">{dict.booking.cancellationPolicy}</p>
              <p className="mt-1">{cancellation}</p>
            </div>
          ) : null}

          <div className="mt-8 border-t border-slate-200 pt-6 text-sm text-slate-600">
            <p className="font-semibold text-slate-700">{dict.confirmation.hotelContact}</p>
            <p className="mt-1">
              {[config.contact.addressLine, config.contact.city, getCountryName(config.contact.country, ctx.locale)].filter(Boolean).join(", ")}
            </p>
            {config.contact.phone ? <p>{config.contact.phone}</p> : null}
            {config.contact.email ? <p>{config.contact.email}</p> : null}
            <p className="mt-3 text-xs text-slate-500">{mailSent ? formatText(dict.confirmation.emailHint, { email: booking.guestEmail }) : dict.confirmation.saveHint}</p>
          </div>

          <div className="mt-8 flex flex-wrap gap-3 print:hidden">
            <PrintButton label={dict.confirmation.print} />
            <Link
              href={ctx.nav.homeHref}
              className="inline-flex h-12 items-center justify-center rounded-full bg-[var(--w-primary)] px-6 text-sm font-semibold uppercase tracking-[0.12em] text-white"
            >
              {dict.confirmation.backToSite}
            </Link>
          </div>
        </div>
      </div>
    </Section>
  );
}
