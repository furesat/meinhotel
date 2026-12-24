// Localized URL segments for the tenant websites.
//
// A German guest should read a German address (/de/zimmer-suiten), an English
// one an English address (/en/rooms-suites) — mixed-language URLs read as a
// half-finished translation and they rank badly. The Next.js folder names stay
// in ONE canonical language so the app router keeps working; this module is the
// only place that knows how a canonical segment is spelled per locale.
//
//   websiteHref()  canonical → localized   (every link the site renders)
//   middleware     localized → canonical   (every request that comes back in)
//
// Pure and dependency-free so both the edge middleware and the pages can use it.

import { WEBSITE_LOCALES, type WebsiteLocale } from "@/lib/website/locale";

export const WEBSITE_ROUTE_KEYS = [
  "rooms",
  "offers",
  "hotel",
  "wellness",
  "culinary",
  "summer",
  "winter",
  "experiences",
  "facilities",
  "gallery",
  "contact",
  "journey",
  "faq",
  "book",
  "legal",
] as const;

export type WebsiteRouteKey = (typeof WEBSITE_ROUTE_KEYS)[number];

/**
 * canonical segment → how it is spelled in each published language.
 * The canonical spelling is always accepted too, so links shared before a
 * translation existed keep resolving.
 */
export const WEBSITE_ROUTE_SLUGS: Record<WebsiteRouteKey, Record<WebsiteLocale, string>> = {
  rooms: { de: "zimmer-suiten", en: "rooms-suites", tr: "odalar-suitler" },
  offers: { de: "angebote", en: "offers", tr: "teklifler" },
  hotel: { de: "hotel", en: "hotel", tr: "otel" },
  wellness: { de: "wellness", en: "wellness", tr: "spa" },
  culinary: { de: "kulinarik", en: "dining", tr: "gastronomi" },
  summer: { de: "sommer", en: "summer", tr: "yaz" },
  winter: { de: "winter", en: "winter", tr: "kis" },
  experiences: { de: "erlebnisse", en: "experiences", tr: "deneyimler" },
  facilities: { de: "ausstattung", en: "facilities", tr: "olanaklar" },
  gallery: { de: "galerie", en: "gallery", tr: "galeri" },
  contact: { de: "kontakt", en: "contact", tr: "iletisim" },
  journey: { de: "anreise", en: "getting-here", tr: "ulasim" },
  faq: { de: "faq", en: "faq", tr: "sss" },
  book: { de: "buchen", en: "book", tr: "rezervasyon" },
  legal: { de: "impressum-datenschutz", en: "legal-privacy", tr: "kunye-gizlilik" },
};

/**
 * Segments that must never be translated: the booking confirmation is reached
 * by token (nobody types it, and a changed spelling would break a guest's saved
 * link), and /p/ carries the hotel's own free pages.
 */
const UNTRANSLATED_SEGMENTS = new Set(["booking", "p", "sitemap.xml", "robots.txt"]);

function isRouteKey(value: string): value is WebsiteRouteKey {
  return (WEBSITE_ROUTE_KEYS as readonly string[]).includes(value);
}

/** How `key` is spelled in `locale` (falls back to the canonical spelling). */
export function localizedSegment(key: WebsiteRouteKey, locale: WebsiteLocale): string {
  return WEBSITE_ROUTE_SLUGS[key]?.[locale] ?? key;
}

/**
 * Which canonical route a public segment belongs to. The requested locale wins,
 * then any other language's spelling, then the canonical spelling itself — so a
 * German link still resolves if a guest lands on it from the English site.
 */
export function canonicalSegment(segment: string, locale: WebsiteLocale): WebsiteRouteKey | null {
  const value = segment.toLowerCase();
  for (const key of WEBSITE_ROUTE_KEYS) {
    if (WEBSITE_ROUTE_SLUGS[key][locale] === value) return key;
  }
  for (const key of WEBSITE_ROUTE_KEYS) {
    for (const candidate of WEBSITE_LOCALES) {
      if (WEBSITE_ROUTE_SLUGS[key][candidate] === value) return key;
    }
  }
  return isRouteKey(value) ? value : null;
}

function splitPath(path: string): { segments: string[]; trailing: boolean } {
  const trailing = path.length > 1 && path.endsWith("/");
  return { segments: path.split("/").filter(Boolean), trailing };
}

/** "/rooms/panorama-suite" + "de" → "/zimmer-suiten/panorama-suite". */
export function localizePath(path: string, locale: WebsiteLocale): string {
  const { segments } = splitPath(path);
  if (!segments.length) return "/";
  const [first, ...rest] = segments;
  if (UNTRANSLATED_SEGMENTS.has(first)) return `/${segments.join("/")}`;
  const key = isRouteKey(first) ? first : null;
  const head = key ? localizedSegment(key, locale) : first;
  return `/${[head, ...rest].join("/")}`;
}

/** "/zimmer-suiten/panorama-suite" + "de" → "/rooms/panorama-suite". */
export function canonicalizePath(path: string, locale: WebsiteLocale): string {
  const { segments } = splitPath(path);
  if (!segments.length) return "/";
  const [first, ...rest] = segments;
  if (UNTRANSLATED_SEGMENTS.has(first)) return `/${segments.join("/")}`;
  const key = canonicalSegment(first, locale);
  return `/${[key ?? first, ...rest].join("/")}`;
}
