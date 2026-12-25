// Navigation model for a tenant website. Pure: it turns the routing context into
// plain {href,label} data that both Server and Client Components can consume
// (functions cannot cross the client boundary, so links are precomputed here).
//
// The menu is not a fixed list. A hotel without a spa must not have a "Wellness"
// entry that opens an empty page, so everything except the four pages every
// hotel has — rooms, the house itself, contact and booking — is opt-in and
// appears only once the hotel has written content for it.

import type { WebsiteDictionary } from "@/lib/website/i18n";
import type { WebsiteLocale } from "@/lib/website/locale";
import { websiteHref, WEBSITE_ROUTES, type WebsiteRouting } from "@/lib/website/urls";

export type WebsiteNavItem = { key: string; href: string; label: string };

export type WebsiteNav = {
  /** The main menu, in the order the story is told. */
  items: WebsiteNavItem[];
  /** Service links — footer column and the bottom of the mobile menu. */
  secondary: WebsiteNavItem[];
  bookHref: string;
  contactHref: string;
  legalHref: string;
  homeHref: string;
  localeLinks: { locale: WebsiteLocale; href: string; active: boolean }[];
};

export function buildNav({
  routing,
  locale,
  locales,
  dict,
  pathname = "/",
  sections = [],
  extraPages = [],
}: {
  routing: Pick<WebsiteRouting, "basePath">;
  locale: WebsiteLocale;
  locales: readonly WebsiteLocale[];
  dict: WebsiteDictionary;
  /** Current page path WITHOUT the locale prefix, e.g. "/rooms". */
  pathname?: string;
  /** Route keys the hotel has content for (see loadWebsiteSections). */
  sections?: readonly string[];
  extraPages?: { slug: string; title: string }[];
}): WebsiteNav {
  const has = (key: string) => sections.includes(key);
  const link = (key: string, path: string, label: string): WebsiteNavItem => ({
    key,
    href: websiteHref(routing, locale, path),
    label,
  });

  const items: WebsiteNavItem[] = [
    link("hotel", WEBSITE_ROUTES.hotel, dict.nav.hotel),
    link("rooms", WEBSITE_ROUTES.rooms, dict.nav.rooms),
    ...(has("wellness") ? [link("wellness", WEBSITE_ROUTES.wellness, dict.nav.wellness)] : []),
    ...(has("culinary") ? [link("culinary", WEBSITE_ROUTES.culinary, dict.nav.culinary)] : []),
    ...(has("experiences") ? [link("experiences", WEBSITE_ROUTES.experiences, dict.nav.experiences)] : []),
    ...(has("summer") ? [link("summer", WEBSITE_ROUTES.summer, dict.nav.summer)] : []),
    ...(has("winter") ? [link("winter", WEBSITE_ROUTES.winter, dict.nav.winter)] : []),
    ...(has("offers") ? [link("offers", WEBSITE_ROUTES.offers, dict.nav.offers)] : []),
    ...extraPages.map((page) => ({
      key: `page:${page.slug}`,
      href: websiteHref(routing, locale, WEBSITE_ROUTES.page(page.slug)),
      label: page.title,
    })),
  ];

  const secondary: WebsiteNavItem[] = [
    link("contact", WEBSITE_ROUTES.contact, dict.nav.contact),
    ...(has("journey") ? [link("journey", WEBSITE_ROUTES.journey, dict.nav.journey)] : []),
    ...(has("gallery") ? [link("gallery", WEBSITE_ROUTES.gallery, dict.nav.gallery)] : []),
    link("facilities", WEBSITE_ROUTES.facilities, dict.nav.facilities),
    ...(has("faq") ? [link("faq", WEBSITE_ROUTES.faq, dict.nav.faq)] : []),
  ];

  return {
    items,
    secondary,
    bookHref: websiteHref(routing, locale, WEBSITE_ROUTES.book),
    contactHref: websiteHref(routing, locale, WEBSITE_ROUTES.contact),
    legalHref: websiteHref(routing, locale, WEBSITE_ROUTES.legal),
    homeHref: websiteHref(routing, locale, WEBSITE_ROUTES.home),
    localeLinks: locales.map((candidate) => ({
      locale: candidate,
      href: websiteHref(routing, candidate, pathname),
      active: candidate === locale,
    })),
  };
}
