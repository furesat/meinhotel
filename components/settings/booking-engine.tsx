/* eslint-disable @typescript-eslint/no-explicit-any */
import Link from "next/link";
import { headers } from "next/headers";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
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

  const checks: { ok: boolean; label: string; fix?: { href: string; label: string }; critical?: boolean }[] = [
    {
      ok: serviceKeyConfigured,
      critical: true,
      label: serviceKeyConfigured
        ? "Sunucu anahtarı (SUPABASE_SERVICE_ROLE_KEY) yapılandırılmış"
        : "SUPABASE_SERVICE_ROLE_KEY env değişkeni eksik — public sayfa açılmaz (hosting ayarlarına ekleyin)",
    },
    {
      ok: online.enabled,
      critical: true,
      label: online.enabled ? "Online rezervasyon açık" : "Online rezervasyon kapalı (“Portalda gizle” işaretli)",
      fix: { href: "/settings?section=hotel-defaults&open=online", label: "Online ayarları aç" },
    },
    {
      ok: Boolean(roomTypesRes.data?.length) && unlinkedCount === 0,
      label:
        unlinkedCount > 0
          ? `${unlinkedCount} oda kategorisi fiyat motoruna bağlı değil`
          : roomTypesRes.data?.length
            ? "Oda tipleri fiyat motoruna bağlı"
            : "Hiç oda tipi yok — kategorileri eşitleyin",
      fix: { href: "/dashboard/rates/rate-plans", label: "Oda kategorilerini eşitle" },
    },
    {
      ok: sellablePlans.length > 0,
      label:
        sellablePlans.length > 0
          ? online.onlineAgencyId
            ? `Online kanalda satılabilir ${sellablePlans.length} plan var (acente: ${onlineAgencyName ?? "?"} + genel planlar)`
            : "Online kanalda satılabilir plan var (genel planlar)"
          : activePlans.length > 0
            ? "Aktif planların hiçbiri online kanalda satılamıyor — hepsi başka acentelere özel. Genel bir plan ya da online acentenin planını oluşturun"
            : "Aktif fiyat planı yok (ör. BAR oluşturun)",
      fix: { href: "/dashboard/rates/rate-plans", label: "Fiyat planları" },
    },
    {
      ok: Boolean(online.onlineAgencyId),
      label: online.onlineAgencyId
        ? `Online satış acentesi: ${onlineAgencyName ?? "tanımsız kayıt"} — bu acentenin fiyatları otomatik kullanılır`
        : "Online satış acentesi seçilmemiş — motor yalnızca genel (acentesiz) planları satar; acente bazlı fiyat için Online ayarlarından acente seçin",
      fix: { href: "/settings?section=hotel-defaults&open=online", label: "Online ayarları" },
    },
    {
      ok: Boolean(upcomingRatesRes.data?.length),
      label: upcomingRatesRes.data?.length
        ? "Bugünden ileriye takvim fiyatı girilmiş"
        : "İleri tarihli takvim fiyatı yok — fiyat girilmeyen günler satışa kapalıdır",
      fix: { href: "/dashboard/rates/calendar", label: "Fiyat takvimi" },
    },
    {
      ok: Boolean(siteRes?.data?.slug ?? brand.subdomain),
      label: (siteRes?.data?.slug ?? brand.subdomain)
        ? `Kısa adres tanımlı: ${websiteBase}`
        : "Kısa adres (subdomain) tanımlı değil — site otel kimliğiyle çalışır, isterseniz profilde belirleyin",
      fix: { href: "/settings?section=hotel-profile", label: "Otel profili" },
    },
    {
      ok: websiteConfig.domains.some((domain) => domain.verified),
      label: websiteConfig.domains.length
        ? `Alan adları: ${websiteConfig.domains.map((domain) => `${domain.hostname}${domain.verified ? "" : " (doğrulanmadı)"}`).join(", ")}`
        : "Kendi alan adı bağlanmamış — site şimdilik bu adres üzerinden yayında (website_domains kaydı ekleyip DNS yönlendirin)",
    },
    {
      ok: ariTokenConfigured,
      label: ariTokenConfigured
        ? "Google ARI feed'i etkin (GOOGLE_ARI_TOKEN tanımlı)"
        : "Google ARI feed'i kapalı — GOOGLE_ARI_TOKEN env değişkeni ekleyin (Google Hotel entegrasyonu için)",
    },
    {
      ok: mailConfigured(),
      label: mailConfigured()
        ? "E-posta gönderimi etkin (misafire onay + otele bildirim)"
        : "E-posta gönderimi kapalı — RESEND_API_KEY ve MAIL_FROM env değişkenlerini ekleyin (rezervasyon yine kaydedilir, e-posta gitmez)",
    },
    {
      ok: Boolean(resolveHotelRecipient(hotel.settings, (hotel.contact_email as string) ?? null)),
      label: resolveHotelRecipient(hotel.settings, (hotel.contact_email as string) ?? null)
        ? `Otel bildirim adresi: ${resolveHotelRecipient(hotel.settings, (hotel.contact_email as string) ?? null)}`
        : "Otel bildirim adresi yok — Genel ayarlardaki 'Rezervasyon e-postası' alanını doldurun",
      fix: { href: "/settings?section=hotel-defaults&open=general", label: "Genel ayarlar" },
    },
  ];
  const criticalBlocked = checks.some((c) => c.critical && !c.ok);

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle>Booking Engine — Rezervasyon Linkiniz</CardTitle>
          <CardDescription>
            Misafirleriniz bu adresten canlı fiyat ve müsaitlikle rezervasyon yapar. Tüm davranış PMS ayarlarından
            anlık okunur — buradaki bir değişiklik bir sonraki sayfa yüklemesinde yansır.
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
              Sayfayı aç ↗
            </a>
            <Link
              href="/settings?section=hotel-defaults&open=online"
              className="rounded-xl border bg-white px-4 py-2 text-sm font-medium hover:bg-slate-50"
            >
              Online rezervasyon ayarları
            </Link>
          </div>
          {criticalBlocked ? (
            <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
              Sayfa şu anda misafirlere kapalı — aşağıdaki kritik maddeleri tamamlayın.
            </p>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Otel Web Sitesi</CardTitle>
          <CardDescription>
            Her otelin kendi web sitesi ve rezervasyon motoru vardır. İçerik, marka ve diller otelin kendi
            ayarlarından okunur; oda, fiyat ve müsaitlik doğrudan PMS&apos;ten gelir.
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
              Web sitesini aç ↗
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
              ? `Web sitesi kaydı mevcut · diller: ${websiteConfig.locales.join(", ")} · para birimi: ${websiteConfig.currency}`
              : "Henüz website_sites kaydı yok — site, otel tanımı ve tema ayarlarından türetilmiş varsayılanlarla yayında."}
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Hazırlık Kontrolü</CardTitle>
          <CardDescription>Booking engine ve Google Hotel yayını için durum.</CardDescription>
        </CardHeader>
        <CardContent>
          <ul className="space-y-2">
            {checks.map((check, index) => (
              <li key={index} className="flex flex-wrap items-center gap-2 rounded-xl border p-3 text-sm">
                <span className={check.ok ? "text-emerald-600" : "text-rose-600"}>{check.ok ? "✓" : "✗"}</span>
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
