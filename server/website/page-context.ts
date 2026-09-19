// Per-request context for every public website page: which tenant, which locale,
// how links must be built and which dictionary to render with.
//
// Pages call this ONCE and pass plain data down. Resolution failures return null
// so the page can answer 404 — a request for an unknown tenant must never fall
// back to "some" hotel.

import { headers } from "next/headers";
import type { Metadata } from "next";
import { loadWebsiteSections, loadWebsiteTenant, type WebsiteTenant } from "@/server/website/service";
import { getWebsiteDictionary, type WebsiteDictionary } from "@/lib/website/i18n";
import { negotiateLocale, resolveLocale, type WebsiteLocale } from "@/lib/website/locale";
import { buildNav, type WebsiteNav } from "@/lib/website/nav";
import { localeAlternates, websiteUrl, type WebsiteRouting } from "@/lib/website/urls";
import { seoDescription } from "@/lib/website/seo";
import { configText } from "@/lib/website/config";

export type WebsitePageContext = {
  tenantKey: string;
  tenant: WebsiteTenant;
  locale: WebsiteLocale;
  dict: WebsiteDictionary;
  routing: WebsiteRouting;
  /** Route keys the hotel has content for (navigation + section gating). */
  sections: string[];
  nav: WebsiteNav;
};

async function routingFor(tenantKey: string, primaryDomain: string | null): Promise<WebsiteRouting> {
  const headerList = await headers();
  const host = headerList.get("x-forwarded-host") ?? headerList.get("host");
  const proto = headerList.get("x-forwarded-proto") ?? "https";
  const mode = headerList.get("x-website-mode") === "domain" ? "domain" : "path";
  const basePath = headerList.get("x-website-base") ?? (mode === "domain" ? "" : `/hotel/${tenantKey}`);
  return {
    basePath,
    origin: host ? `${proto}://${host}` : null,
    canonicalOrigin: primaryDomain ? `https://${primaryDomain}` : null,
    mode,
  };
}

/**
 * Resolve the tenant + locale for a website page. `pathname` is the page's path
 * without the locale prefix (e.g. "/rooms"), used for the language switcher.
 */
export async function websitePageContext(
  tenantKey: string,
  localeParam: string,
  pathname = "/",
): Promise<WebsitePageContext | null> {
  const tenant = await loadWebsiteTenant(tenantKey);
  if (!tenant || !tenant.config.published) return null;
  const locale = resolveLocale(localeParam, tenant.config.locales, tenant.config.defaultLocale);
  const dict = getWebsiteDictionary(locale);
  const routing = await routingFor(tenantKey, tenant.config.primaryDomain);
  // The menu only offers pages this hotel has content for — see buildNav.
  const sections = await loadWebsiteSections(tenant.config.hotelId);
  return {
    tenantKey,
    tenant,
    locale,
    dict,
    routing,
    sections,
    nav: buildNav({
      routing,
      locale,
      locales: tenant.config.locales,
      dict,
      pathname,
      sections,
    }),
  };
}

/** The locale a first-time visitor should be sent to (URL wins afterwards). */
export async function preferredLocale(tenantKey: string): Promise<WebsiteLocale | null> {
  const tenant = await loadWebsiteTenant(tenantKey);
  if (!tenant) return null;
  const headerList = await headers();
  return negotiateLocale(headerList.get("accept-language"), tenant.config.locales, tenant.config.defaultLocale);
}

/** Shared metadata builder: canonical + hreflang + OpenGraph for one page. */
export function websiteMetadata({
  ctx,
  path,
  title,
  description,
  images = [],
  robots,
}: {
  ctx: WebsitePageContext;
  path: string;
  title: string;
  description?: string;
  images?: string[];
  robots?: Metadata["robots"];
}): Metadata {
  const { config } = ctx.tenant;
  const canonical = websiteUrl(ctx.routing, ctx.locale, path);
  const fallbackDescription = configText(config.seo.description, ctx.locale, config) || configText(config.content.intro, ctx.locale, config);
  const resolvedDescription = seoDescription(description || fallbackDescription || config.name);
  const ogImages = images.length ? images : config.seo.ogImageUrl ? [config.seo.ogImageUrl] : config.brand.heroImages.slice(0, 1).map((image) => image.url);

  return {
    title: `${title} | ${config.name}`,
    description: resolvedDescription,
    ...(config.brand.faviconUrl ? { icons: { icon: config.brand.faviconUrl } } : {}),
    alternates: {
      ...(canonical ? { canonical } : {}),
      languages: localeAlternates(ctx.routing, config.locales, path),
    },
    robots: robots ?? (config.seo.indexable ? { index: true, follow: true } : { index: false, follow: false }),
    openGraph: {
      type: "website",
      siteName: config.name,
      title: `${title} | ${config.name}`,
      description: resolvedDescription,
      locale: ctx.locale,
      ...(canonical ? { url: canonical } : {}),
      ...(ogImages.length ? { images: ogImages } : {}),
    },
    twitter: {
      card: ogImages.length ? "summary_large_image" : "summary",
      title: `${title} | ${config.name}`,
      description: resolvedDescription,
      ...(ogImages.length ? { images: ogImages } : {}),
    },
  };
}
