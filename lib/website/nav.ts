// Navigation model for a tenant website. Pure: it turns the routing context into
// plain {href,label} data that both Server and Client Components can consume
// (functions cannot cross the client boundary, so links are precomputed here).

import type { WebsiteDictionary } from "@/lib/website/i18n";
import type { WebsiteLocale } from "@/lib/website/locale";
import { websiteHref, WEBSITE_ROUTES, type WebsiteRouting } from "@/lib/website/urls";

export type WebsiteNavItem = { key: string; href: string; label: string };

export type WebsiteNav = {
  items: WebsiteNavItem[];
  bookHref: string;
  homeHref: string;
  localeLinks: { locale: WebsiteLocale; href: string; active: boolean }[];
};

export function buildNav({
  routing,
  locale,
  locales,
  dict,
  pathname = "/",
  extraPages = [],
}: {
  routing: Pick<WebsiteRouting, "basePath">;
  locale: WebsiteLocale;
  locales: readonly WebsiteLocale[];
  dict: WebsiteDictionary;
  /** Current page path WITHOUT the locale prefix, e.g. "/rooms". */
  pathname?: string;
  extraPages?: { slug: string; title: string }[];
}): WebsiteNav {
  const items: WebsiteNavItem[] = [
    { key: "rooms", href: websiteHref(routing, locale, WEBSITE_ROUTES.rooms), label: dict.nav.rooms },
    { key: "offers", href: websiteHref(routing, locale, WEBSITE_ROUTES.offers), label: dict.nav.offers },
    { key: "hotel", href: websiteHref(routing, locale, WEBSITE_ROUTES.hotel), label: dict.nav.hotel },
    { key: "facilities", href: websiteHref(routing, locale, WEBSITE_ROUTES.facilities), label: dict.nav.facilities },
    { key: "gallery", href: websiteHref(routing, locale, WEBSITE_ROUTES.gallery), label: dict.nav.gallery },
    { key: "contact", href: websiteHref(routing, locale, WEBSITE_ROUTES.contact), label: dict.nav.contact },
    ...extraPages.map((page) => ({
      key: `page:${page.slug}`,
      href: websiteHref(routing, locale, WEBSITE_ROUTES.page(page.slug)),
      label: page.title,
    })),
  ];

  return {
    items,
    bookHref: websiteHref(routing, locale, WEBSITE_ROUTES.book),
    homeHref: websiteHref(routing, locale, WEBSITE_ROUTES.home),
    localeLinks: locales.map((candidate) => ({
      locale: candidate,
      href: websiteHref(routing, candidate, pathname),
      active: candidate === locale,
    })),
  };
}
