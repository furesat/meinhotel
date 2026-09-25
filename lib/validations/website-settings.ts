// The hotel-website settings catalog.
//
// Editing a tenant website must not require SQL. This module describes every
// editable field ONCE; the same catalog drives the settings forms and the server
// action that validates and saves them — exactly like the hotel-definition
// catalog does for the PMS settings.
//
// PURE: it turns plain form values into the JSON/column shape `website_sites`
// (and `website_room_content`) expect, and returns machine-readable error codes
// instead of sentences, so the UI stays translatable.

import { WEBSITE_LOCALES, type WebsiteLocale } from "@/lib/website/locale";
import { PAYMENT_MODES, PAYMENT_MODES_WITHOUT_PROVIDER } from "@/lib/website/payment";

export type WebsiteFieldType =
  | "text"
  | "textarea"
  | "email"
  | "url"
  | "color"
  | "time"
  | "number"
  | "toggle"
  | "slug"
  /** One input per locale → { de, en, tr } */
  | "localized"
  /** One textarea per locale → { de, en, tr } */
  | "localizedLong"
  /** One textarea per locale, ONE ITEM PER LINE → [{ de, en, tr }, …] (zipped by line) */
  | "localizedLines"
  | "locales"
  | "paymentModes";

export type WebsiteFieldDef = { key: string; type: WebsiteFieldType };

export type WebsiteGroupKey = "site" | "brand" | "content" | "contact" | "policies" | "seo";

export type WebsiteGroupDef = {
  key: WebsiteGroupKey;
  /** "columns" writes real columns of website_sites; otherwise one JSONB column. */
  target: "columns" | "json";
  fields: WebsiteFieldDef[];
};

const f = (key: string, type: WebsiteFieldType = "text"): WebsiteFieldDef => ({ key, type });

export const WEBSITE_SETTINGS_CATALOG: WebsiteGroupDef[] = [
  {
    key: "site",
    target: "columns",
    fields: [
      f("slug", "slug"),
      f("published", "toggle"),
      f("default_locale", "text"),
      f("locales", "locales"),
      f("currency", "text"),
      f("payment_modes", "paymentModes"),
    ],
  },
  {
    key: "brand",
    target: "json",
    fields: [
      f("logoUrl", "url"),
      f("faviconUrl", "url"),
      f("primaryColor", "color"),
      f("accentColor", "color"),
      f("surfaceColor", "color"),
      f("headingFont"),
      f("bodyFont"),
    ],
  },
  {
    key: "content",
    target: "json",
    fields: [
      f("tagline", "localized"),
      f("intro", "localizedLong"),
      f("about", "localizedLong"),
      f("facilitiesIntro", "localized"),
      f("locationIntro", "localized"),
      f("galleryIntro", "localized"),
      f("offersIntro", "localized"),
    ],
  },
  {
    key: "contact",
    target: "json",
    fields: [
      f("addressLine"),
      f("postalCode"),
      f("city"),
      f("country"),
      f("phone"),
      f("email", "email"),
      f("whatsapp"),
      f("mapUrl", "url"),
      f("latitude", "number"),
      f("longitude", "number"),
      f("social.instagram", "url"),
      f("social.facebook", "url"),
      f("social.x", "url"),
      f("social.tripadvisor", "url"),
      f("social.youtube", "url"),
    ],
  },
  {
    key: "policies",
    target: "json",
    fields: [
      f("checkInTime", "time"),
      f("checkOutTime", "time"),
      f("askAddress", "toggle"),
      f("cancellation", "localizedLong"),
      f("children", "localizedLong"),
      f("pets", "localizedLong"),
      f("house", "localizedLong"),
      f("taxNote", "localizedLong"),
      f("taxId"),
    ],
  },
  {
    key: "seo",
    target: "json",
    fields: [f("title", "localized"), f("description", "localizedLong"), f("ogImageUrl", "url"), f("indexable", "toggle")],
  },
];

export const WEBSITE_GROUP_KEYS = WEBSITE_SETTINGS_CATALOG.map((group) => group.key);

export function websiteGroup(key: string): WebsiteGroupDef | null {
  return WEBSITE_SETTINGS_CATALOG.find((group) => group.key === key) ?? null;
}

export type WebsiteSettingsError =
  | "unknown_group"
  | "invalid_slug"
  | "invalid_color"
  | "invalid_time"
  | "invalid_email"
  | "invalid_number"
  | "invalid_locale"
  | "empty_locales"
  | "invalid_currency"
  | "invalid_payment_mode"
  | "invalid_room_type";

export type ParsedGroup = { ok: true; value: Record<string, unknown> } | { ok: false; field: string; error: WebsiteSettingsError };

export type FormValues = {
  get(name: string): string | null;
  getAll(name: string): string[];
};

/** Adapt a FormData (or a plain record, in tests) to the reader this module uses. */
export function formValues(source: Record<string, string | string[] | undefined>): FormValues {
  return {
    get(name) {
      const value = source[name];
      if (Array.isArray(value)) return value[0] ?? null;
      return value ?? null;
    },
    getAll(name) {
      const value = source[name];
      if (Array.isArray(value)) return value;
      return value === undefined ? [] : [value];
    },
  };
}

const TRIM = (value: string | null) => (value ?? "").trim();
const isOn = (value: string | null) => value === "on" || value === "true" || value === "1";

function localizedValue(
  values: FormValues,
  key: string,
): Record<string, string> | null {
  const result: Record<string, string> = {};
  for (const locale of WEBSITE_LOCALES) {
    const text = TRIM(values.get(`${key}.${locale}`));
    if (text) result[locale] = text;
  }
  return Object.keys(result).length ? result : null;
}

/**
 * Localized LIST field: one item per line, zipped across locales by line index.
 * ("WLAN\nBalkon" + "Wi-Fi\nBalcony" → [{de:"WLAN",en:"Wi-Fi"}, {de:"Balkon",en:"Balcony"}])
 * A locale with fewer lines simply contributes nothing to the extra items.
 */
function localizedLines(values: FormValues, key: string): Record<string, string>[] {
  const perLocale = new Map<WebsiteLocale, string[]>();
  let length = 0;
  for (const locale of WEBSITE_LOCALES) {
    const lines = TRIM(values.get(`${key}.${locale}`))
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);
    perLocale.set(locale, lines);
    length = Math.max(length, lines.length);
  }
  const items: Record<string, string>[] = [];
  for (let index = 0; index < length; index += 1) {
    const item: Record<string, string> = {};
    for (const locale of WEBSITE_LOCALES) {
      const line = perLocale.get(locale)?.[index];
      if (line) item[locale] = line;
    }
    if (Object.keys(item).length) items.push(item);
  }
  return items;
}

function setPath(target: Record<string, unknown>, path: string, value: unknown): void {
  const parts = path.split(".");
  let node = target;
  for (const part of parts.slice(0, -1)) {
    const next = node[part];
    node = next && typeof next === "object" && !Array.isArray(next) ? (next as Record<string, unknown>) : (node[part] = {});
  }
  node[parts[parts.length - 1]] = value;
}

/**
 * Parse one settings group. Unknown keys are ignored (the form can never inject
 * a column), and every value is validated before it can reach the database.
 */
export function parseWebsiteGroup(groupKey: string, values: FormValues): ParsedGroup {
  const group = websiteGroup(groupKey);
  if (!group) return { ok: false, field: "__group", error: "unknown_group" };

  const result: Record<string, unknown> = {};

  for (const field of group.fields) {
    switch (field.type) {
      case "slug": {
        const slug = TRIM(values.get(field.key)).toLowerCase();
        if (!/^[a-z0-9][a-z0-9-]{1,62}$/.test(slug)) return { ok: false, field: field.key, error: "invalid_slug" };
        result[field.key] = slug;
        break;
      }
      case "toggle":
        setPath(result, field.key, isOn(values.get(field.key)));
        break;
      case "color": {
        const color = TRIM(values.get(field.key));
        if (color && !/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(color)) return { ok: false, field: field.key, error: "invalid_color" };
        setPath(result, field.key, color || null);
        break;
      }
      case "time": {
        const time = TRIM(values.get(field.key));
        if (time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return { ok: false, field: field.key, error: "invalid_time" };
        setPath(result, field.key, time || null);
        break;
      }
      case "email": {
        const email = TRIM(values.get(field.key));
        if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { ok: false, field: field.key, error: "invalid_email" };
        setPath(result, field.key, email || null);
        break;
      }
      case "number": {
        const raw = TRIM(values.get(field.key));
        if (!raw) {
          setPath(result, field.key, null);
          break;
        }
        const parsed = Number(raw.replace(",", "."));
        if (!Number.isFinite(parsed)) return { ok: false, field: field.key, error: "invalid_number" };
        setPath(result, field.key, parsed);
        break;
      }
      case "localized":
      case "localizedLong":
        setPath(result, field.key, localizedValue(values, field.key));
        break;
      case "localizedLines":
        setPath(result, field.key, localizedLines(values, field.key));
        break;
      case "locales": {
        const selected = values
          .getAll(field.key)
          .map((value) => value.trim())
          .filter((value): value is WebsiteLocale => (WEBSITE_LOCALES as readonly string[]).includes(value));
        if (!selected.length) return { ok: false, field: field.key, error: "empty_locales" };
        result[field.key] = [...new Set(selected)];
        break;
      }
      case "paymentModes": {
        const selected = values
          .getAll(field.key)
          .map((value) => value.trim())
          .filter(Boolean);
        for (const mode of selected) {
          if (!(PAYMENT_MODES as readonly string[]).includes(mode)) return { ok: false, field: field.key, error: "invalid_payment_mode" };
        }
        // Until a payment provider is connected only the provider-free modes
        // are stored (pay at hotel), so the saved config never promises a
        // payment flow the booking engine cannot run.
        const usable = [...new Set(selected)].filter((mode) =>
          (PAYMENT_MODES_WITHOUT_PROVIDER as readonly string[]).includes(mode),
        );
        result[field.key] = usable.length ? usable : ["pay_at_hotel"];
        break;
      }
      case "url":
      case "textarea":
      case "text":
      default:
        setPath(result, field.key, TRIM(values.get(field.key)) || null);
        break;
    }
  }

  // Column group: cross-field rules the database cannot express on its own.
  if (group.target === "columns") {
    const locales = (result.locales as string[]) ?? [];
    const defaultLocale = String(result.default_locale ?? "");
    if (!(WEBSITE_LOCALES as readonly string[]).includes(defaultLocale)) return { ok: false, field: "default_locale", error: "invalid_locale" };
    if (!locales.includes(defaultLocale)) return { ok: false, field: "default_locale", error: "invalid_locale" };
    const currency = String(result.currency ?? "").toUpperCase();
    if (currency && !/^[A-Z]{3}$/.test(currency)) return { ok: false, field: "currency", error: "invalid_currency" };
    result.currency = currency || null;
  }

  return { ok: true, value: result };
}

export type ParsedRoomContent =
  | { ok: true; value: Record<string, unknown> }
  | { ok: false; field: string; error: WebsiteSettingsError };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Marketing content for ONE existing PMS room type. */
export function parseWebsiteRoomContent(values: FormValues): ParsedRoomContent {
  const roomTypeId = TRIM(values.get("room_type_id"));
  if (!UUID_RE.test(roomTypeId)) return { ok: false, field: "room_type_id", error: "invalid_room_type" };

  const slug = TRIM(values.get("slug")).toLowerCase();
  if (!/^[a-z0-9][a-z0-9-]{0,80}$/.test(slug)) return { ok: false, field: "slug", error: "invalid_slug" };

  const sizeRaw = TRIM(values.get("size_sqm"));
  let size: number | null = null;
  if (sizeRaw) {
    const parsed = Number(sizeRaw);
    if (!Number.isFinite(parsed) || parsed <= 0) return { ok: false, field: "size_sqm", error: "invalid_number" };
    size = Math.round(parsed);
  }

  const sortRaw = TRIM(values.get("sort_order"));
  const sort = sortRaw ? Number(sortRaw) : 0;
  if (!Number.isFinite(sort)) return { ok: false, field: "sort_order", error: "invalid_number" };

  return {
    ok: true,
    value: {
      room_type_id: roomTypeId,
      slug,
      title: localizedValue(values, "title") ?? {},
      description: localizedValue(values, "description") ?? {},
      highlights: localizedLines(values, "highlights"),
      amenities: localizedLines(values, "amenities"),
      view_label: localizedValue(values, "view_label") ?? {},
      size_sqm: size,
      bed_setup: TRIM(values.get("bed_setup")) || null,
      published: isOn(values.get("published")),
      sort_order: Math.round(sort),
    },
  };
}

export type ParsedExtra = { ok: true; value: Record<string, unknown> } | { ok: false; field: string; error: WebsiteSettingsError };

/** One bookable extra. Prices are entered in major units and stored as cents. */
export function parseWebsiteExtra(values: FormValues): ParsedExtra {
  const code = TRIM(values.get("code")).toUpperCase().replace(/[^A-Z0-9_]/g, "_");
  if (!code) return { ok: false, field: "code", error: "invalid_slug" };

  const priceRaw = TRIM(values.get("price")).replace(",", ".");
  const price = priceRaw ? Number(priceRaw) : 0;
  if (!Number.isFinite(price) || price < 0) return { ok: false, field: "price", error: "invalid_number" };

  const quantityRaw = TRIM(values.get("max_quantity"));
  const quantity = quantityRaw ? Number(quantityRaw) : 1;
  if (!Number.isFinite(quantity) || quantity < 1) return { ok: false, field: "max_quantity", error: "invalid_number" };

  const sortRaw = TRIM(values.get("sort_order"));
  const sort = sortRaw ? Number(sortRaw) : 0;
  if (!Number.isFinite(sort)) return { ok: false, field: "sort_order", error: "invalid_number" };

  return {
    ok: true,
    value: {
      code,
      name: localizedValue(values, "name") ?? {},
      description: localizedValue(values, "description") ?? {},
      pricing_mode: TRIM(values.get("pricing_mode")) || "per_stay",
      price_cents: Math.round(price * 100),
      max_quantity: Math.round(quantity),
      active: isOn(values.get("active")),
      sort_order: Math.round(sort),
    },
  };
}
