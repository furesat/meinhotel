// Tenant website configuration — ONE place that turns raw PMS rows into the
// object every website component reads. Nothing about a hotel's branding,
// contact data, policies or SEO is allowed to live inside a component.
//
// Two sources are merged, in priority order:
//   1. public.website_sites  — the website CMS row (may not exist yet)
//   2. hotels + hotels.settings.hotelDefinition — what the PMS already knows
// so a tenant that has never opened the website settings still gets a complete,
// correct website from its PMS data alone.
//
// Pure and dependency-free: it takes plain rows and returns plain data, which
// makes it unit-testable and safe to pass into Client Components.

import {
  normalizeLocales,
  pickLocalized,
  type LocalizedText,
  type WebsiteLocale,
} from "@/lib/website/locale";

export type WebsiteImage = {
  url: string;
  alt: LocalizedText;
  caption?: LocalizedText;
  width?: number | null;
  height?: number | null;
};

export type WebsiteFacility = {
  code: string;
  icon: string | null;
  name: LocalizedText;
  description?: LocalizedText;
};

export type WebsiteSocialLinks = {
  instagram: string | null;
  facebook: string | null;
  x: string | null;
  tripadvisor: string | null;
  youtube: string | null;
};

export type TenantWebsiteConfig = {
  hotelId: string;
  slug: string;
  published: boolean;
  name: string;
  legalName: string | null;
  starRating: number | null;
  conceptName: string | null;
  timezone: string;
  currency: string;
  locales: WebsiteLocale[];
  defaultLocale: WebsiteLocale;
  brand: {
    logoUrl: string | null;
    faviconUrl: string | null;
    primaryColor: string;
    accentColor: string;
    surfaceColor: string;
    headingFont: string;
    bodyFont: string;
    heroImages: WebsiteImage[];
  };
  content: {
    tagline: LocalizedText;
    intro: LocalizedText;
    about: LocalizedText;
    facilitiesIntro: LocalizedText;
    locationIntro: LocalizedText;
    galleryIntro: LocalizedText;
    offersIntro: LocalizedText;
  };
  contact: {
    addressLine: string | null;
    postalCode: string | null;
    city: string | null;
    country: string | null;
    phone: string | null;
    email: string | null;
    whatsapp: string | null;
    mapUrl: string | null;
    latitude: number | null;
    longitude: number | null;
    social: WebsiteSocialLinks;
  };
  policies: {
    checkInTime: string | null;
    checkOutTime: string | null;
    cancellation: LocalizedText;
    children: LocalizedText;
    pets: LocalizedText;
    house: LocalizedText;
    taxNote: LocalizedText;
    taxId: string | null;
    /** Ask for a postal address in the booking form (some markets require it). */
    askAddress: boolean;
  };
  facilities: WebsiteFacility[];
  seo: {
    title: LocalizedText;
    description: LocalizedText;
    ogImageUrl: string | null;
    indexable: boolean;
  };
  paymentModes: string[];
  analytics: Record<string, string>;
  domains: { hostname: string; isPrimary: boolean; verified: boolean }[];
  primaryDomain: string | null;
};

export const WEBSITE_BRAND_DEFAULTS = {
  primaryColor: "#1c3f39",
  accentColor: "#c2a25a",
  surfaceColor: "#faf7f2",
  headingFont: "'Georgia', 'Times New Roman', serif",
  bodyFont: "'Inter', system-ui, -apple-system, 'Segoe UI', sans-serif",
} as const;

export type HotelRowForWebsite = {
  id: string;
  name: string;
  currency?: string | null;
  timezone?: string | null;
  country?: string | null;
  legal_name?: string | null;
  legal_address?: string | null;
  tax_id?: string | null;
  contact_email?: string | null;
  settings?: unknown;
};

export type WebsiteSiteRow = {
  slug?: string | null;
  published?: boolean | null;
  default_locale?: string | null;
  locales?: string[] | null;
  currency?: string | null;
  brand?: unknown;
  content?: unknown;
  contact?: unknown;
  policies?: unknown;
  facilities?: unknown;
  seo?: unknown;
  payment_modes?: string[] | null;
  analytics?: unknown;
};

export type WebsiteDomainRow = {
  hostname: string;
  is_primary?: boolean | null;
  verified?: boolean | null;
};

function obj(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function str(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function num(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() && Number.isFinite(Number(value))) return Number(value);
  return null;
}

function localized(value: unknown): LocalizedText {
  if (typeof value === "string") return value.trim() || null;
  if (value && typeof value === "object" && !Array.isArray(value)) return value as Record<string, string>;
  return null;
}

function hex(value: unknown, fallback: string): string {
  const candidate = str(value);
  return candidate && /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(candidate) ? candidate : fallback;
}

export function toWebsiteImages(value: unknown): WebsiteImage[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((entry): WebsiteImage | null => {
      if (typeof entry === "string") return str(entry) ? { url: entry.trim(), alt: null } : null;
      const record = obj(entry);
      const url = str(record.url);
      if (!url) return null;
      return {
        url,
        alt: localized(record.alt),
        caption: localized(record.caption),
        width: num(record.width),
        height: num(record.height),
      };
    })
    .filter((image): image is WebsiteImage => image !== null);
}

function toFacilities(value: unknown): WebsiteFacility[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((entry): WebsiteFacility | null => {
      const record = obj(entry);
      const name = localized(record.name) ?? localized(entry);
      const code = str(record.code) ?? (typeof entry === "string" ? entry.trim().toLowerCase().replace(/\s+/g, "-") : null);
      if (!name || !code) return null;
      return { code, icon: str(record.icon), name, description: localized(record.description) };
    })
    .filter((facility): facility is WebsiteFacility => facility !== null);
}

/** A hotel slug is always safe for a URL, even when nothing is configured. */
export function websiteSlug(hotelId: string, ...candidates: (string | null | undefined)[]): string {
  for (const candidate of candidates) {
    const value = (candidate ?? "").trim().toLowerCase();
    if (/^[a-z0-9][a-z0-9-]{1,62}$/.test(value)) return value;
  }
  return hotelId;
}

/**
 * Build the tenant's website configuration. `site` and `domains` are optional so
 * a hotel works before the website tables are populated (or even migrated).
 */
export function buildWebsiteConfig({
  hotel,
  site,
  domains = [],
  heroImages = [],
}: {
  hotel: HotelRowForWebsite;
  site?: WebsiteSiteRow | null;
  domains?: WebsiteDomainRow[];
  heroImages?: WebsiteImage[];
}): TenantWebsiteConfig {
  const definition = obj(obj(hotel.settings).hotelDefinition);
  const profile = obj(definition.profile);
  const theme = obj(definition.theme);
  const general = obj(definition.general);
  const online = obj(definition.online);

  const siteBrand = obj(site?.brand);
  const siteContent = obj(site?.content);
  const siteContact = obj(site?.contact);
  const sitePolicies = obj(site?.policies);
  const siteSeo = obj(site?.seo);
  const siteSocial = obj(siteContact.social);

  const { locales, defaultLocale } = normalizeLocales(
    site?.locales ?? null,
    (str(site?.default_locale) ?? str(general.defaultLanguage) ?? "de") as WebsiteLocale,
  );

  const verifiedDomains = domains
    .filter((domain) => str(domain.hostname))
    .map((domain) => ({
      hostname: String(domain.hostname).trim().toLowerCase(),
      isPrimary: domain.is_primary === true,
      verified: domain.verified === true,
    }));
  const primaryDomain =
    verifiedDomains.find((domain) => domain.isPrimary && domain.verified)?.hostname ??
    verifiedDomains.find((domain) => domain.verified)?.hostname ??
    null;

  const configuredHero = toWebsiteImages(siteBrand.heroImages);

  return {
    hotelId: hotel.id,
    slug: websiteSlug(hotel.id, site?.slug, str(profile.subdomain)),
    published: site ? site.published !== false : true,
    name: hotel.name,
    legalName: str(hotel.legal_name),
    starRating: num(profile.starRating),
    conceptName: str(profile.conceptName),
    timezone: str(hotel.timezone) ?? "Europe/Vienna",
    currency: str(site?.currency) ?? str(hotel.currency) ?? "EUR",
    locales,
    defaultLocale,
    brand: {
      logoUrl: str(siteBrand.logoUrl) ?? str(theme.logoUrl) ?? str(profile.logoUrl),
      faviconUrl: str(siteBrand.faviconUrl) ?? str(theme.faviconUrl),
      primaryColor: hex(siteBrand.primaryColor ?? theme.primaryColor, WEBSITE_BRAND_DEFAULTS.primaryColor),
      accentColor: hex(siteBrand.accentColor ?? theme.accentColor, WEBSITE_BRAND_DEFAULTS.accentColor),
      surfaceColor: hex(siteBrand.surfaceColor, WEBSITE_BRAND_DEFAULTS.surfaceColor),
      headingFont: str(siteBrand.headingFont) ?? WEBSITE_BRAND_DEFAULTS.headingFont,
      bodyFont: str(siteBrand.bodyFont) ?? WEBSITE_BRAND_DEFAULTS.bodyFont,
      heroImages: configuredHero.length ? configuredHero : heroImages,
    },
    content: {
      tagline: localized(siteContent.tagline) ?? localized(profile.conceptName),
      intro: localized(siteContent.intro) ?? localized(profile.description),
      about: localized(siteContent.about) ?? localized(profile.description),
      facilitiesIntro: localized(siteContent.facilitiesIntro),
      locationIntro: localized(siteContent.locationIntro),
      galleryIntro: localized(siteContent.galleryIntro),
      offersIntro: localized(siteContent.offersIntro),
    },
    contact: {
      addressLine: str(siteContact.addressLine) ?? str(hotel.legal_address),
      postalCode: str(siteContact.postalCode),
      city: str(siteContact.city),
      country: str(siteContact.country) ?? str(hotel.country),
      phone: str(siteContact.phone),
      email: str(siteContact.email) ?? str(general.reservationEmail) ?? str(hotel.contact_email),
      whatsapp: str(siteContact.whatsapp) ?? str(online.whatsapp),
      mapUrl: str(siteContact.mapUrl),
      latitude: num(siteContact.latitude) ?? num(profile.latitude),
      longitude: num(siteContact.longitude) ?? num(profile.longitude),
      social: {
        instagram: str(siteSocial.instagram),
        facebook: str(siteSocial.facebook),
        x: str(siteSocial.x) ?? str(siteSocial.twitter),
        tripadvisor: str(siteSocial.tripadvisor),
        youtube: str(siteSocial.youtube),
      },
    },
    policies: {
      checkInTime: str(sitePolicies.checkInTime) ?? str(general.checkInTime),
      checkOutTime: str(sitePolicies.checkOutTime) ?? str(general.checkOutTime),
      cancellation: localized(sitePolicies.cancellation),
      children: localized(sitePolicies.children),
      pets: localized(sitePolicies.pets),
      house: localized(sitePolicies.house),
      taxNote: localized(sitePolicies.taxNote),
      taxId: str(sitePolicies.taxId) ?? str(hotel.tax_id),
      askAddress: sitePolicies.askAddress === true,
    },
    facilities: toFacilities(site?.facilities),
    seo: {
      title: localized(siteSeo.title),
      description: localized(siteSeo.description) ?? localized(profile.description),
      ogImageUrl: str(siteSeo.ogImageUrl),
      // A hotel that has switched its website off must not be indexed.
      indexable: siteSeo.indexable !== false && (site ? site.published !== false : true),
    },
    paymentModes: (site?.payment_modes ?? []).filter((mode): mode is string => typeof mode === "string" && mode.trim().length > 0),
    analytics: Object.fromEntries(
      Object.entries(obj(site?.analytics))
        .filter(([, value]) => typeof value === "string" && value.trim())
        .map(([key, value]) => [key, String(value).trim()]),
    ),
    domains: verifiedDomains,
    primaryDomain,
  };
}

/** Convenience: resolve a config's localized field in one call. */
export function configText(
  value: LocalizedText,
  locale: WebsiteLocale,
  config: Pick<TenantWebsiteConfig, "defaultLocale">,
  fallback = "",
): string {
  return pickLocalized(value, locale, { defaultLocale: config.defaultLocale, fallback });
}
