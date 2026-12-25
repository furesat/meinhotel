// Link building for tenant websites. Every internal link goes through here so a
// site works identically on a custom domain, a platform subdomain and the
// development path form — and so canonical/alternate URLs stay consistent.

import type { WebsiteLocale } from "@/lib/website/locale";
import { localizePath } from "@/lib/website/routes";

export type WebsiteRouting = {
  /** "" on a tenant domain, "/hotel/<slug>" in path mode. */
  basePath: string;
  /** Absolute origin of the current request, e.g. "https://hotel-a.meinhotel.app". */
  origin: string | null;
  /** Canonical origin (primary custom domain) when one is configured. */
  canonicalOrigin: string | null;
  mode: "domain" | "path";
};

export const WEBSITE_ROUTES = {
  home: "/",
  rooms: "/rooms",
  room: (slug: string) => `/rooms/${encodeURIComponent(slug)}`,
  offers: "/offers",
  offer: (slug: string) => `/offers/${encodeURIComponent(slug)}`,
  hotel: "/hotel",
  wellness: "/wellness",
  culinary: "/culinary",
  summer: "/summer",
  winter: "/winter",
  experiences: "/experiences",
  facilities: "/facilities",
  gallery: "/gallery",
  contact: "/contact",
  journey: "/journey",
  faq: "/faq",
  book: "/book",
  legal: "/legal",
  booking: (token: string) => `/booking/${encodeURIComponent(token)}`,
  page: (slug: string) => `/p/${encodeURIComponent(slug)}`,
} as const;

function joinPath(path: string, locale: WebsiteLocale): string {
  if (!path || path === "/") return "";
  const normalized = path.startsWith("/") ? path : `/${path}`;
  // Links are written against the canonical (folder) names and spelled out in
  // the guest's language here — see lib/website/routes.ts.
  return localizePath(normalized, locale);
}

/** Locale-prefixed, base-path-aware href for an internal website link. */
export function websiteHref(routing: Pick<WebsiteRouting, "basePath">, locale: WebsiteLocale, path = "/"): string {
  return `${routing.basePath}/${locale}${joinPath(path, locale)}` || "/";
}

/** Absolute URL for metadata (canonical, OpenGraph, sitemap). */
export function websiteUrl(routing: WebsiteRouting, locale: WebsiteLocale, path = "/"): string | null {
  const origin = routing.canonicalOrigin ?? routing.origin;
  if (!origin) return null;
  // On the canonical (tenant) origin the base path is always empty.
  const basePath = routing.canonicalOrigin && routing.canonicalOrigin !== routing.origin ? "" : routing.basePath;
  return `${origin.replace(/\/$/, "")}${basePath}/${locale}${joinPath(path, locale)}`;
}

/** hreflang alternates for one page across the tenant's published locales. */
export function localeAlternates(
  routing: WebsiteRouting,
  locales: readonly WebsiteLocale[],
  path = "/",
): Record<string, string> {
  const alternates: Record<string, string> = {};
  for (const locale of locales) {
    const url = websiteUrl(routing, locale, path);
    if (url) alternates[locale] = url;
  }
  return alternates;
}

/** Serialize a stay into the booking-engine query so dates are never re-asked. */
export function bookingHref(
  routing: Pick<WebsiteRouting, "basePath">,
  locale: WebsiteLocale,
  stay?: {
    checkIn?: string | null;
    checkOut?: string | null;
    adults?: number | null;
    childAges?: number[] | null;
    rooms?: number | null;
    roomTypeId?: string | null;
    ratePlanId?: string | null;
    promo?: string | null;
  } | null,
): string {
  const params = new URLSearchParams();
  if (stay?.checkIn) params.set("check_in", stay.checkIn);
  if (stay?.checkOut) params.set("check_out", stay.checkOut);
  if (stay?.adults) params.set("adults", String(stay.adults));
  if (stay?.childAges?.length) params.set("children", stay.childAges.join(","));
  if (stay?.rooms && stay.rooms > 1) params.set("rooms", String(stay.rooms));
  if (stay?.roomTypeId) params.set("room_type", stay.roomTypeId);
  if (stay?.ratePlanId) params.set("rate_plan", stay.ratePlanId);
  if (stay?.promo) params.set("promo", stay.promo);
  const query = params.toString();
  return `${websiteHref(routing, locale, WEBSITE_ROUTES.book)}${query ? `?${query}` : ""}`;
}

/**
 * Where "plan your route" should go.
 *
 * The hotel's own map link wins when it configured one (and is https — an
 * http:// or javascript: value from a settings field must never become an
 * href); otherwise a directions link is built from the coordinates, or failing
 * that from the postal address. Returns null when the hotel has given neither,
 * so the caller can leave the button out instead of linking nowhere.
 */
export function mapsDirectionsUrl(contact: {
  mapUrl?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  addressLine?: string | null;
  postalCode?: string | null;
  city?: string | null;
  country?: string | null;
}): string | null {
  const configured = (contact.mapUrl ?? "").trim();
  if (/^https:\/\/\S+$/i.test(configured)) return configured;

  if (typeof contact.latitude === "number" && typeof contact.longitude === "number") {
    return `https://www.google.com/maps/dir/?api=1&destination=${contact.latitude},${contact.longitude}`;
  }

  const address = [contact.addressLine, [contact.postalCode, contact.city].filter(Boolean).join(" "), contact.country]
    .map((part) => (part ?? "").trim())
    .filter(Boolean)
    .join(", ");
  if (!address) return null;
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(address)}`;
}
