/* eslint-disable @typescript-eslint/no-explicit-any */
import Link from "next/link";
import { headers } from "next/headers";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getBookingEngineStrings } from "@/components/settings/booking-engine-i18n";
import { getAppLanguage } from "@/lib/i18n";
import { CopyField } from "@/components/settings/copy-field";
import { createClient } from "@/lib/supabase/server";
import { readBookingBrand, readOnlineBookingSettings } from "@/lib/booking/settings";
import { buildWebsiteConfig } from "@/lib/website/config";
import { planAvailableForAgency } from "@/lib/booking/search";
import { hotelToday } from "@/lib/front-office/metrics";
import { mailConfigured } from "@/lib/mail/send";
import { resolveHotelRecipient } from "@/lib/mail/booking-confirmation";

// Booking Engine control panel: the hotel's live, same-domain booking link and
// a readiness checklist. Everything it reports is read fresh per request, so
// it always mirrors what the public page will actually do.
export async function BookingEngineSection({ hotel }: { hotel: { id: string; timezone: string; settings?: unknown } & Record<string, unknown> }) {
  const headerList = await headers();
  const host = headerList.get("x-forwarded-host") ?? headerList.get("host") ?? "";
  const proto = headerList.get("x-forwarded-proto") ?? "https";
  const brand = readBookingBrand(hotel.settings);
  const online = readOnlineBookingSettings(hotel.settings);
  const supabaseForSite = await createClient();
  const siteDb = supabaseForSite as any;
  // The website tables are applied manually by the owner — until then the panel
  // falls back to the PMS-derived website configuration instead of failing.
  const [siteRes, domainRes] = await Promise.all([
    siteDb.from("website_sites").select("*").eq("hotel_id", hotel.id).maybeSingle().then(
      (res: any) => res,
      () => ({ data: null }),
    ),
    siteDb.from("website_domains").select("hostname, is_primary, verified").eq("hotel_id", hotel.id).then(
      (res: any) => res,
      () => ({ data: [] }),
    ),
  ]);
  const websiteConfig = buildWebsiteConfig({
    hotel: { id: hotel.id, name: String(hotel.name ?? ""), settings: hotel.settings },
    site: siteRes?.data ?? null,
    domains: domainRes?.data ?? [],
  });
  const slug = websiteConfig.slug;
  const websiteBase = `/hotel/${slug}`;
  const bookingPath = `${websiteBase}/${websiteConfig.defaultLocale}/book`;
  const bookingUrl = host ? `${proto}://${host}${bookingPath}` : bookingPath;
  const websiteUrlValue = host ? `${proto}://${host}${websiteBase}/${websiteConfig.defaultLocale}` : websiteBase;

  const supabase = await createClient();
  const db = supabase as any;
  const today = hotelToday(hotel.timezone);
  const [roomTypesRes, unlinkedRes, plansRes, upcomingRatesRes, agencyRes] = await Promise.all([
    db.from("room_types").select("id").eq("hotel_id", hotel.id).eq("active", true).limit(1),
    db.from("room_categories").select("id").eq("hotel_id", hotel.id).is("room_type_id", null).limit(50),
    // select * so a schema without agency_id (migration pending) still works.
    db.from("rate_plans").select("*").eq("hotel_id", hotel.id).eq("active", true),
    db.from("rate_calendar").select("id").eq("hotel_id", hotel.id).gte("date", today).limit(1),
    online.onlineAgencyId
      ? db.from("agencies").select("id, code, name").eq("hotel_id", hotel.id).eq("id", online.onlineAgencyId).maybeSingle()
      : Promise.resolve({ data: null }),
  ]);
  const activePlans = (plansRes.data ?? []) as any[];
  const sellablePlans = activePlans.filter((plan) => planAvailableForAgency(plan.agency_id ?? null, online.onlineAgencyId));
  const onlineAgencyName = agencyRes.data
    ? [agencyRes.data.code, agencyRes.data.name].filter(Boolean).join(" · ")
    : null;
  const serviceKeyConfigured = Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY);
  const ariTokenConfigured = Boolean(process.env.GOOGLE_ARI_TOKEN);
  const unlinkedCount = (unlinkedRes.data ?? []).length;

  const s = getBookingEngineStrings(await getAppLanguage());
  const recipient = resolveHotelRecipient(hotel.settings, (hotel.contact_email as string) ?? null);
  const roomTypesLinked = Boolean(roomTypesRes.data?.length) && unlinkedCount === 0;
  const pricesEntered = Boolean(upcomingRatesRes.data?.length);
  const hasShortAddress = Boolean(siteRes?.data?.slug ?? brand.subdomain);
  const onlineSettings = "/settings?section=hotel-defaults&open=online";

  const checks: { ok: boolean; label: string; fix?: { href: string; label: string }; critical?: boolean }[] = [
    { ok: serviceKeyConfigured, critical: true, label: serviceKeyConfigured ? s.server[0] : s.server[1] },
    { ok: online.enabled, critical: true, label: online.enabled ? s.online[0] : s.online[1], fix: { href: onlineSettings, label: s.online[2] } },
    {
      ok: roomTypesLinked,
      label: unlinkedCount > 0 ? s.roomTypes.unlinked(unlinkedCount) : roomTypesLinked ? s.roomTypes.ok : s.roomTypes.none,
      fix: { href: "/dashboard/rates/rate-plans", label: s.roomTypes.fix },
    },
    {
      ok: sellablePlans.length > 0,
      label:
        sellablePlans.length > 0
          ? online.onlineAgencyId
            ? s.plans.withAgency(sellablePlans.length, onlineAgencyName ?? s.agency.unknown)
            : s.plans.general
          : activePlans.length > 0
            ? s.plans.otherAgencies
            : s.plans.none,
      fix: { href: "/dashboard/rates/rate-plans", label: s.plans.fix },
    },
    {
      // Optional: without a partner of its own, the general rate plans are sold.
      ok: true,
      label: online.onlineAgencyId ? s.agency.ok(onlineAgencyName ?? s.agency.unknown) : s.agency.missing,
      fix: { href: onlineSettings, label: s.agency.fix },
    },
    { ok: pricesEntered, label: pricesEntered ? s.prices[0] : s.prices[1], fix: { href: "/dashboard/rates/calendar", label: s.prices[2] } },
    {
      ok: hasShortAddress,
      label: hasShortAddress ? s.address.ok(websiteBase) : s.address.missing,
      fix: { href: "/settings?section=hotel-profile", label: s.address.fix },
    },
    {
      ok: websiteConfig.domains.some((domain) => domain.verified),
      label: websiteConfig.domains.length
        ? s.domains.list(websiteConfig.domains.map((domain) => `${domain.hostname}${domain.verified ? "" : ` (${s.domains.unverified})`}`).join(", "))
        : s.domains.missing,
      fix: { href: "/settings?section=website", label: s.domains.fix },
    },
    { ok: ariTokenConfigured, label: ariTokenConfigured ? s.google[0] : s.google[1] },
    { ok: mailConfigured(), label: mailConfigured() ? s.mail[0] : s.mail[1] },
    {
      ok: Boolean(recipient),
      label: recipient ? s.recipient.ok(recipient) : s.recipient.missing,
      fix: { href: "/settings?section=hotel-defaults&open=general", label: s.recipient.fix },
    },
  ];
  const criticalBlocked = checks.some((c) => c.critical && !c.ok);

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle>{s.title}</CardTitle>
          <CardDescription>
            {s.subtitle}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <CopyField value={bookingUrl} />
          <div className="flex flex-wrap gap-2">
            <a
              href={bookingPath}
              target="_blank"
              rel="noopener noreferrer"
              className="rounded-xl bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
            >
              {s.openPage} ↗
            </a>
            <Link
              href={onlineSettings}
              className="rounded-xl border bg-white px-4 py-2 text-sm font-medium hover:bg-slate-50"
            >
              {s.settingsLink}
            </Link>
          </div>
          {criticalBlocked ? (
            <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
              {s.closed}
            </p>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{s.siteTitle}</CardTitle>
          <CardDescription>
            {s.siteSubtitle}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <CopyField value={websiteUrlValue} />
          <div className="flex flex-wrap gap-2">
            <a
              href={`${websiteBase}/${websiteConfig.defaultLocale}`}
              target="_blank"
              rel="noopener noreferrer"
              className="rounded-xl bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800"
            >
              {s.openSite} ↗
            </a>
            {websiteConfig.locales.map((locale) => (
              <a
                key={locale}
                href={`${websiteBase}/${locale}`}
                target="_blank"
                rel="noopener noreferrer"
                className="rounded-xl border bg-white px-3 py-2 text-xs font-semibold uppercase hover:bg-slate-50"
              >
                {locale}
              </a>
            ))}
          </div>
          <p className="text-xs text-slate-500">
            {siteRes?.data
              ? s.siteInfo(websiteConfig.locales.join(", ").toUpperCase(), websiteConfig.currency)
              : s.siteDefaults}
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{s.checkTitle}</CardTitle>
          <CardDescription>{s.checkSubtitle}</CardDescription>
        </CardHeader>
        <CardContent>
          <ul className="space-y-2">
            {checks.map((check, index) => (
              <li key={index} className="flex flex-wrap items-center gap-2 rounded-xl border p-3 text-sm">
                <span className={check.ok ? "text-emerald-700" : "text-rose-700"}>{check.ok ? "✓" : "✗"}</span>
                <span className="min-w-0 flex-1">{check.label}</span>
                {!check.ok && check.fix ? (
                  <Link href={check.fix.href} className="shrink-0 text-xs font-semibold text-blue-600 hover:underline">
                    {check.fix.label} →
                  </Link>
                ) : null}
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
    </div>
  );
}
