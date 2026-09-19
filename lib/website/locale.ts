// Locale handling for the public hotel websites.
//
// The app-level locale registry (lib/localization/registry.ts) defines which
// locales exist at all; a TENANT then picks the subset it publishes and its
// default. Guest-facing content is stored as localized JSON objects
// ({ "de": "...", "en": "..." }) so hotel-generated copy can be translated
// without a schema change — `pickLocalized` resolves them with a deterministic
// fallback chain instead of ever rendering an empty string.

import { DEFAULT_LOCALE, SUPPORTED_LOCALES, type SupportedLocale } from "@/lib/localization/registry";

export type WebsiteLocale = SupportedLocale;

export const WEBSITE_LOCALES: readonly WebsiteLocale[] = SUPPORTED_LOCALES;
export const WEBSITE_DEFAULT_LOCALE: WebsiteLocale = DEFAULT_LOCALE;

/** A translated value as stored in JSONB — or a plain string for legacy data. */
export type LocalizedText = string | Partial<Record<string, string>> | null | undefined;

export function isWebsiteLocale(value: unknown): value is WebsiteLocale {
  return typeof value === "string" && (WEBSITE_LOCALES as readonly string[]).includes(value);
}

/**
 * Narrow a tenant's configured locale list to the ones this app can render.
 * Always returns at least one locale, with the default first.
 */
export function normalizeLocales(
  requested: unknown,
  fallbackDefault: WebsiteLocale = WEBSITE_DEFAULT_LOCALE,
): { locales: WebsiteLocale[]; defaultLocale: WebsiteLocale } {
  const list = Array.isArray(requested) ? requested.filter(isWebsiteLocale) : [];
  const unique = [...new Set(list)];
  const defaultLocale = isWebsiteLocale(fallbackDefault) ? fallbackDefault : WEBSITE_DEFAULT_LOCALE;
  if (!unique.length) return { locales: [defaultLocale], defaultLocale };
  const locales = unique.includes(defaultLocale) ? [defaultLocale, ...unique.filter((l) => l !== defaultLocale)] : unique;
  return { locales, defaultLocale: locales[0] };
}

/** Resolve the locale of a request against what the tenant actually publishes. */
export function resolveLocale(
  requested: string | undefined | null,
  available: readonly WebsiteLocale[],
  defaultLocale: WebsiteLocale,
): WebsiteLocale {
  if (isWebsiteLocale(requested) && available.includes(requested)) return requested;
  return available.includes(defaultLocale) ? defaultLocale : (available[0] ?? WEBSITE_DEFAULT_LOCALE);
}

/**
 * Pick the best language from an Accept-Language header (used only as a hint
 * for the first visit — the URL stays the source of truth afterwards).
 */
export function negotiateLocale(
  acceptLanguage: string | null | undefined,
  available: readonly WebsiteLocale[],
  defaultLocale: WebsiteLocale,
): WebsiteLocale {
  const entries = (acceptLanguage ?? "")
    .split(",")
    .map((part) => {
      const [tag, ...params] = part.trim().split(";");
      const q = params.map((p) => p.trim()).find((p) => p.startsWith("q="));
      return { tag: tag.trim().toLowerCase(), q: q ? Number(q.slice(2)) || 0 : 1 };
    })
    .filter((entry) => entry.tag)
    .sort((a, b) => b.q - a.q);
  for (const entry of entries) {
    const base = entry.tag.split("-")[0];
    if (isWebsiteLocale(base) && available.includes(base)) return base;
  }
  return resolveLocale(null, available, defaultLocale);
}

/**
 * Resolve a localized value: requested locale → tenant default → any other
 * available translation → the provided fallback. Plain strings pass through, so
 * a value migrated from a single-language column keeps working.
 */
export function pickLocalized(
  value: LocalizedText,
  locale: WebsiteLocale,
  options: { defaultLocale?: WebsiteLocale; fallback?: string } = {},
): string {
  const fallback = options.fallback ?? "";
  if (value == null) return fallback;
  if (typeof value === "string") return value.trim() || fallback;
  if (typeof value !== "object") return fallback;
  const record = value as Record<string, unknown>;
  const order = [locale, options.defaultLocale ?? WEBSITE_DEFAULT_LOCALE, ...WEBSITE_LOCALES];
  for (const key of order) {
    const candidate = record[key];
    if (typeof candidate === "string" && candidate.trim()) return candidate.trim();
  }
  for (const candidate of Object.values(record)) {
    if (typeof candidate === "string" && candidate.trim()) return candidate.trim();
  }
  return fallback;
}

/** Same as pickLocalized for a list of localized values (e.g. amenities). */
export function pickLocalizedList(
  value: unknown,
  locale: WebsiteLocale,
  options: { defaultLocale?: WebsiteLocale } = {},
): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((entry) => pickLocalized(entry as LocalizedText, locale, options))
    .map((entry) => entry.trim())
    .filter(Boolean);
}

/** Intl locale tag for money/date formatting on the public site. */
export function websiteIntlTag(locale: WebsiteLocale): string {
  switch (locale) {
    case "de":
      return "de-DE";
    case "tr":
      return "tr-TR";
    case "en":
      return "en-GB";
    default:
      return "de-DE";
  }
}

/**
 * Resolve a localized LIST. Two shapes occur in the wild and both are accepted:
 *   { de: ["…", "…"], en: [...] }   — one translated list per locale
 *   [{ de: "…" }, { de: "…" }]      — a list of translated items
 * Returns [] rather than throwing on anything else, so a hand-edited JSONB
 * value can never break a page render.
 */
export function pickLocalizedStrings(
  value: unknown,
  locale: WebsiteLocale,
  options: { defaultLocale?: WebsiteLocale } = {},
): string[] {
  if (Array.isArray(value)) return pickLocalizedList(value, locale, options);
  if (!value || typeof value !== "object") return [];
  const record = value as Record<string, unknown>;
  const order = [locale, options.defaultLocale ?? WEBSITE_DEFAULT_LOCALE, ...WEBSITE_LOCALES];
  for (const key of order) {
    const candidate = record[key];
    if (Array.isArray(candidate)) {
      const list = candidate.filter((entry): entry is string => typeof entry === "string" && entry.trim().length > 0);
      if (list.length) return list.map((entry) => entry.trim());
    }
  }
  for (const candidate of Object.values(record)) {
    if (Array.isArray(candidate)) {
      const list = candidate.filter((entry): entry is string => typeof entry === "string" && entry.trim().length > 0);
      if (list.length) return list.map((entry) => entry.trim());
    }
  }
  return [];
}
