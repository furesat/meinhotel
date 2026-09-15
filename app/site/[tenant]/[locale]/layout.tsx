import type { CSSProperties } from "react";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { websitePageContext, websiteMetadata } from "@/server/website/page-context";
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
  if (!ctx) return { title: "Hotel" };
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
  if (!ctx) notFound();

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
