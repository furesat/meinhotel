import type { CSSProperties } from "react";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { websitePageContext, websiteMetadata } from "@/server/website/page-context";
import { websiteServiceConfigured } from "@/server/website/service";
import { SiteHeader } from "@/components/website/site-header";
import { SiteFooter } from "@/components/website/site-footer";
import { StickyBookCta } from "@/components/website/sticky-cta";
import { RevealObserver } from "@/components/website/reveal";
import { configText } from "@/lib/website/config";
import { buildNav } from "@/lib/website/nav";

// Tenant websites are rendered per request: prices, availability and the hotel's
// own settings must never be served from a stale cache. Content-only sections
// are cheap enough that this stays fast, and the heavy parts (availability) are
// fetched by the booking engine on demand.
export const dynamic = "force-dynamic";

type Params = { tenant: string; locale: string };

export async function generateMetadata({ params }: { params: Promise<Params> }): Promise<Metadata> {
  const { tenant, locale } = await params;
  const ctx = await websitePageContext(tenant, locale);
  if (!ctx) return { title: "Hotel", robots: { index: false, follow: false } };
  const { config } = ctx.tenant;
  return websiteMetadata({
    ctx,
    path: "/",
    title: configText(config.seo.title, ctx.locale, config) || config.name,
  });
}

export default async function TenantWebsiteLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<Params>;
}) {
  const { tenant, locale } = await params;
  const ctx = await websitePageContext(tenant, locale);
  if (!ctx) {
    // A missing server key is a DEPLOYMENT problem, not a wrong URL: say so
    // instead of showing the guest (and the operator) a bare 404.
    if (!websiteServiceConfigured()) return <WebsiteNotConfigured />;
    notFound();
  }

  const { config } = ctx.tenant;
  const headerList = await headers();
  const path = headerList.get("x-website-path") ?? "";
  const onBookingFlow = /\/(book|buchen|rezervasyon|booking)(\/|$)/i.test(path);
  // The layout receives the canonical current path from middleware. Preserve it
  // when switching languages, rather than sending every guest to the homepage.
  const currentNav = buildNav({
    routing: ctx.routing,
    locale: ctx.locale,
    locales: config.locales,
    dict: ctx.dict,
    pathname: path || "/",
    sections: ctx.sections,
  });
  // Which pages open on a full-bleed photograph. Only those may let the header
  // float transparently over their first screen; anywhere else it would sit as
  // white type on white paper.
  const onHeroPage =
    path === "" ||
    path === "/" ||
    /^\/(wellness|culinary|summer|winter|experiences|journey|faq)(\/|$)/.test(path) ||
    /^\/rooms\/[^/]+$/.test(path);

  // Home-only custom shell for the isolated MARS preview; subpages retain their existing layout.
  if (config.hotelId === "f680ea3c-2a13-46f2-abe0-05258f576808" && ctx.locale === "de" && (path === "" || path === "/")) {
    return <div lang="de" className="hotel-site min-h-screen w-full min-w-0 max-w-full">{children}</div>;
  }

  const brandStyle = {
    "--w-primary": config.brand.primaryColor,
    "--w-accent": config.brand.accentColor,
    "--w-surface": config.brand.surfaceColor,
    "--w-heading-font": config.brand.headingFont,
    "--w-body-font": config.brand.bodyFont,
  } as CSSProperties;

  return (
    <div lang={ctx.locale} className="hotel-site min-h-screen w-full min-w-0 max-w-full" style={brandStyle}>
      {/* The editorial serif + neutral sans of the default theme. Loaded as a
          stylesheet rather than through next/font so the build never depends on
          reaching Google — a tenant that configured its own fonts simply never
          uses these families, and the CSS fallback chain covers a blocked or
          slow request. */}
      <link rel="preconnect" href="https://fonts.googleapis.com" />
      <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
      {/* eslint-disable-next-line @next/next/no-page-custom-font --
          the rule assumes one global font set; these belong to the tenant
          websites only and must not load in the PMS shell. */}
      <link
        rel="stylesheet"
        href="https://fonts.googleapis.com/css2?family=Cormorant+Garamond:ital,wght@0,400;0,500;0,600;1,400&family=Inter:wght@300;400;500&display=swap"
      />

      <SiteHeader
        nav={currentNav}
        brandName={config.name}
        logoUrl={config.brand.logoUrl}
        phone={config.contact.phone}
        dict={ctx.dict}
        // Content pages open on a full-bleed hero, so the bar floats over the
        // photograph; the booking engine has no hero and needs a solid bar.
        transparent={onHeroPage && !onBookingFlow}
      />
      <main id="content" className={onHeroPage && !onBookingFlow ? "pt-16 sm:pt-[72px] xl:pt-0" : "pt-16 sm:pt-[72px]"}>
        {children}
      </main>
      <SiteFooter config={config} nav={currentNav} dict={ctx.dict} />
      {onBookingFlow ? null : (
        <StickyBookCta bookHref={ctx.nav.bookHref} label={ctx.dict.common.bookNow} phone={config.contact.phone} />
      )}
      <RevealObserver />
    </div>
  );
}

/**
 * Shown when the deployment cannot read any tenant: SUPABASE_SERVICE_ROLE_KEY
 * is not set on this site. Kept deliberately plain and unbranded — at this
 * point the hotel's own configuration could not be loaded either.
 */
function WebsiteNotConfigured() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 px-6 py-16 text-center font-sans text-slate-700">
      <div className="max-w-md space-y-3">
        <p className="text-lg font-semibold text-slate-900">Diese Website ist noch nicht freigeschaltet.</p>
        <p className="text-sm">This website is not live yet — the server is missing its database key.</p>
        <p className="text-sm">Bu web sitesi henüz yayında değil — sunucu veritabanı anahtarı tanımlı değil.</p>
        <p className="pt-4 text-xs text-slate-500">
          Administrator: set <code className="rounded bg-slate-200 px-1.5 py-0.5">SUPABASE_SERVICE_ROLE_KEY</code> in the
          deployment environment.
        </p>
      </div>
    </main>
  );
}
