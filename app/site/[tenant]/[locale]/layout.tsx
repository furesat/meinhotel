import type { CSSProperties } from "react";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { websitePageContext, websiteMetadata } from "@/server/website/page-context";
import { websiteServiceConfigured } from "@/server/website/service";
import { SiteHeader } from "@/components/website/site-header";
import { SiteFooter } from "@/components/website/site-footer";
import { StickyBookCta } from "@/components/website/sticky-cta";
import { configText } from "@/lib/website/config";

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
  const onBookingFlow = /\/(book|booking)(\/|$)/.test(path);

  const brandStyle = {
    "--w-primary": config.brand.primaryColor,
    "--w-accent": config.brand.accentColor,
    "--w-surface": config.brand.surfaceColor,
    "--w-heading-font": config.brand.headingFont,
    "--w-body-font": config.brand.bodyFont,
  } as CSSProperties;

  return (
    <div lang={ctx.locale} className="hotel-site min-h-screen" style={brandStyle}>
      <SiteHeader
        nav={ctx.nav}
        brandName={config.name}
        logoUrl={config.brand.logoUrl}
        phone={config.contact.phone}
        dict={ctx.dict}
      />
      <main>{children}</main>
      <SiteFooter config={config} nav={ctx.nav} dict={ctx.dict} />
      {onBookingFlow ? null : (
        <StickyBookCta bookHref={ctx.nav.bookHref} label={ctx.dict.common.bookNow} phone={config.contact.phone} />
      )}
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
