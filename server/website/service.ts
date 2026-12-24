/* eslint-disable @typescript-eslint/no-explicit-any */
// Server-side data access for the public hotel websites.
//
// Runs WITHOUT a user session (the visitor is anonymous) through the same
// service-role client the existing booking engine uses. Every query in this file
// is scoped to ONE hotel id that was resolved from the routing key — the browser
// never supplies a hotel id, so a visitor can never reach another tenant's data.
//
// Schema resilience: the website tables are applied manually by the hotel owner.
// Until a migration is applied, every website read degrades to "no content"
// instead of crashing, so the site keeps working on PMS data alone.

import { cache } from "react";
import { createServiceClient } from "@/lib/supabase/service";
import { resolveBookingHotel } from "@/lib/booking/resolve-hotel";
import { readOnlineBookingSettings, type OnlineBookingSettings } from "@/lib/booking/settings";
import { hotelToday } from "@/lib/front-office/metrics";
import { hostnameVariants, normalizeHostname } from "@/lib/website/hostname";
import {
  buildWebsiteConfig,
  type HotelRowForWebsite,
  type TenantWebsiteConfig,
  type WebsiteImage,
} from "@/lib/website/config";
import { buildWebsiteRooms, roomTypesWithRooms, type WebsiteRoom } from "@/lib/website/rooms";
import { toWebsiteExtra, type WebsiteExtra } from "@/lib/website/extras";
import { toWebsiteStories, type WebsiteStory } from "@/lib/website/stories";
import { pickLocalized, type LocalizedText, type WebsiteLocale } from "@/lib/website/locale";

const HOTEL_COLUMNS =
  "id, name, currency, timezone, settings, contact_email, country, legal_name, legal_address, tax_id";

export type WebsiteTenant = {
  hotel: HotelRowForWebsite;
  config: TenantWebsiteConfig;
  online: OnlineBookingSettings;
  today: string;
};

export type WebsiteOffer = {
  id: string;
  slug: string;
  title: string;
  description: string;
  badge: string;
  terms: string;
  imageUrl: string | null;
  ratePlanId: string | null;
  promoCode: string | null;
  minNights: number | null;
  validFrom: string | null;
  validTo: string | null;
};

export type WebsitePage = {
  slug: string;
  kind: string;
  title: string;
  excerpt: string;
  blocks: unknown[];
  heroImageUrl: string | null;
  showInNav: boolean;
};

/**
 * True when a PostgREST error says the relation/column does not exist — i.e. the
 * website migration has not been applied yet in this environment.
 */
export function isMissingWebsiteSchema(error: any): boolean {
  if (!error) return false;
  if (["42P01", "42703", "PGRST205", "PGRST204", "PGRST202"].includes(String(error.code ?? ""))) return true;
  const message = String(error.message ?? "");
  return /does not exist|schema cache|could not find the (table|function)/i.test(message);
}

async function safeRows<T = any>(query: PromiseLike<{ data: T[] | null; error: any }>): Promise<T[]> {
  const { data, error } = await query;
  if (error) {
    if (isMissingWebsiteSchema(error)) return [];
    return [];
  }
  return data ?? [];
}

async function safeRow<T = any>(query: PromiseLike<{ data: T | null; error: any }>): Promise<T | null> {
  const { data, error } = await query;
  if (error) return null;
  return data ?? null;
}

function db(): any | null {
  return createServiceClient() as any;
}

/**
 * Whether this deployment can serve public websites at all. Without
 * SUPABASE_SERVICE_ROLE_KEY every tenant lookup returns null, which would
 * otherwise be indistinguishable from "unknown hotel" — and a deployment
 * mistake would look like a broken link.
 */
export function websiteServiceConfigured(): boolean {
  return createServiceClient() !== null;
}

/**
 * Resolve the tenant behind a routing key. The key is either a hostname (custom
 * domain) or a slug (platform subdomain / dev path / hotel id). Ambiguity is
 * never guessed: an unknown key resolves to null and the visitor gets a 404.
 */
export const loadWebsiteTenant = cache(async (tenantKey: string): Promise<WebsiteTenant | null> => {
  const client = db();
  if (!client || !tenantKey) return null;

  const key = tenantKey.trim().toLowerCase();
  let hotelId: string | null = null;
  let siteRow: any = null;

  if (key.includes(".")) {
    // Custom domain: only a VERIFIED domain row may route to a tenant.
    const hostname = normalizeHostname(key);
    if (!hostname) return null;
    const domains = await safeRows(
      client
        .from("website_domains")
        .select("hotel_id, hostname, verified")
        .in("hostname", hostnameVariants(hostname))
        .eq("verified", true)
        .limit(2),
    );
    const owners = new Set(domains.map((row: any) => row.hotel_id));
    if (owners.size !== 1) return null; // 0 = unknown host, >1 = misconfigured → refuse
    hotelId = domains[0].hotel_id as string;
  } else {
    const sites = await safeRows(
      client.from("website_sites").select("*").eq("slug", key).limit(2),
    );
    if (sites.length === 1) {
      siteRow = sites[0];
      hotelId = sites[0].hotel_id as string;
    } else if (sites.length > 1) {
      return null; // ambiguous slug → refuse rather than pick a tenant
    }
  }

  let hotel: HotelRowForWebsite | null = null;
  if (hotelId) {
    hotel = await safeRow(client.from("hotels").select(HOTEL_COLUMNS).eq("id", hotelId).maybeSingle());
  } else {
    // Fall back to the existing booking-engine resolution (hotel id or the
    // hotelDefinition.profile.subdomain setting) so every hotel has a website
    // before it ever opens the website settings.
    const resolved = await resolveBookingHotel(client, key);
    if (!resolved) return null;
    hotel = await safeRow(client.from("hotels").select(HOTEL_COLUMNS).eq("id", resolved.id).maybeSingle());
  }
  if (!hotel) return null;

  if (!siteRow) {
    siteRow = await safeRow(client.from("website_sites").select("*").eq("hotel_id", hotel.id).maybeSingle());
  }
  const domains = await safeRows(
    client.from("website_domains").select("hostname, is_primary, verified").eq("hotel_id", hotel.id),
  );
  const heroMedia = await safeRows(
    client
      .from("website_media")
      .select("url, alt, caption, width, height, sort_order")
      .eq("hotel_id", hotel.id)
      .eq("collection", "hero")
      .order("sort_order"),
  );

  const heroImages: WebsiteImage[] = heroMedia.map((row: any) => ({
    url: row.url,
    alt: row.alt ?? null,
    caption: row.caption ?? null,
    width: row.width ?? null,
    height: row.height ?? null,
  }));

  return {
    hotel,
    config: buildWebsiteConfig({ hotel, site: siteRow, domains, heroImages }),
    online: readOnlineBookingSettings(hotel.settings),
    today: hotelToday(hotel.timezone ?? "Europe/Vienna"),
  };
});

/** Room types + marketing content, merged into the website view model. */
export const loadWebsiteRooms = cache(
  async (hotelId: string, locale: WebsiteLocale, defaultLocale: WebsiteLocale): Promise<WebsiteRoom[]> => {
    const client = db();
    if (!client) return [];
    const [roomTypes, content, media, categories, rooms] = await Promise.all([
      safeRows(client.from("room_types").select("*").eq("hotel_id", hotelId).eq("active", true)),
      safeRows(client.from("website_room_content").select("*").eq("hotel_id", hotelId).order("sort_order")),
      safeRows(
        client
          .from("website_media")
          .select("room_type_id, url, alt, caption, width, height, sort_order")
          .eq("hotel_id", hotelId)
          .eq("collection", "room")
          .order("sort_order"),
      ),
      safeRows(client.from("room_categories").select("id, room_type_id").eq("hotel_id", hotelId)),
      safeRows(client.from("rooms").select("id, category_id").eq("hotel_id", hotelId)),
    ]);
    return buildWebsiteRooms({ roomTypes: roomTypesWithRooms(roomTypes, categories, rooms), content, media, locale, defaultLocale });
  },
);

/**
 * Every editorial block the hotel has written (experiences, guest voices, the
 * seasons, spa areas, courses, journey legs, FAQ). One query per request — the
 * rows are short and every page needs a different slice of them, so filtering in
 * memory beats a query per section.
 */
export const loadWebsiteStories = cache(async (hotelId: string): Promise<WebsiteStory[]> => {
  const client = db();
  if (!client) return [];
  const rows = await safeRows(
    client
      .from("website_stories")
      .select("id, kind, slug, sort_order, published, title, subtitle, body, bullets, image_url, image_alt, link_url, meta")
      .eq("hotel_id", hotelId)
      .eq("published", true)
      .order("sort_order"),
  );
  return toWebsiteStories(rows);
});

/**
 * Which sections this hotel actually has something to show in — the navigation
 * must never link a page that would render an empty state. Three head queries,
 * deduplicated per request by cache().
 */
export const loadWebsiteSections = cache(async (hotelId: string): Promise<string[]> => {
  const client = db();
  if (!client) return [];
  const [stories, offers, gallery] = await Promise.all([
    loadWebsiteStories(hotelId),
    safeRows(client.from("website_offers").select("id").eq("hotel_id", hotelId).eq("active", true).limit(1)),
    safeRows(
      client.from("website_media").select("id").eq("hotel_id", hotelId).eq("collection", "gallery").limit(1),
    ),
  ]);

  const sections = new Set<string>();
  for (const story of stories) {
    if (story.kind === "wellness") sections.add("wellness");
    if (story.kind === "culinary") sections.add("culinary");
    if (story.kind === "experience") sections.add("experiences");
    if (story.kind === "journey") sections.add("journey");
    if (story.kind === "faq") sections.add("faq");
    if (story.kind === "season") {
      if (story.slug === "winter") sections.add("winter");
      else sections.add("summer");
    }
  }
  if (offers.length) sections.add("offers");
  if (gallery.length) sections.add("gallery");
  return [...sections];
});

/**
 * The lowest published nightly rate per room type, for the "ab € …" on a
 * marketing page. It reads the SAME rate calendar the booking engine sells
 * from (through the website_from_prices function), so the site can never
 * advertise a price the engine will not honour. Missing function / no rates →
 * empty map, and the card simply shows no price rather than a wrong one.
 */
export const loadWebsiteFromPrices = cache(
  async (hotelId: string, from: string, days = 180): Promise<Record<string, { cents: number; currency: string }>> => {
    const client = db();
    if (!client) return {};
    const to = new Date(`${from}T00:00:00Z`);
    to.setUTCDate(to.getUTCDate() + Math.max(1, days));
    const { data, error } = await client.rpc("website_from_prices", {
      p_hotel_id: hotelId,
      p_from: from,
      p_to: to.toISOString().slice(0, 10),
    });
    if (error || !Array.isArray(data)) return {};
    const prices: Record<string, { cents: number; currency: string }> = {};
    for (const row of data as any[]) {
      const cents = Number(row?.min_price_cents);
      if (!row?.room_type_id || !Number.isFinite(cents) || cents <= 0) continue;
      prices[String(row.room_type_id)] = { cents: Math.round(cents), currency: String(row.currency ?? "EUR") };
    }
    return prices;
  },
);

export const loadWebsiteGallery = cache(async (hotelId: string): Promise<WebsiteImage[]> => {
  const client = db();
  if (!client) return [];
  const rows = await safeRows(
    client
      .from("website_media")
      .select("url, alt, caption, width, height, sort_order")
      .eq("hotel_id", hotelId)
      .eq("collection", "gallery")
      .order("sort_order"),
  );
  return rows.map((row: any) => ({
    url: row.url,
    alt: row.alt ?? null,
    caption: row.caption ?? null,
    width: row.width ?? null,
    height: row.height ?? null,
  }));
});

export const loadWebsiteOffers = cache(
  async (
    hotelId: string,
    locale: WebsiteLocale,
    defaultLocale: WebsiteLocale,
    today: string,
  ): Promise<WebsiteOffer[]> => {
    const client = db();
    if (!client) return [];
    const rows = await safeRows(
      client.from("website_offers").select("*").eq("hotel_id", hotelId).eq("active", true).order("sort_order"),
    );
    const options = { defaultLocale };
    return rows
      .filter((row: any) => (!row.valid_from || row.valid_from <= today) && (!row.valid_to || row.valid_to >= today))
      .map((row: any) => ({
        id: row.id,
        slug: row.slug,
        title: pickLocalized(row.title as LocalizedText, locale, { ...options, fallback: row.slug }),
        description: pickLocalized(row.description as LocalizedText, locale, options),
        badge: pickLocalized(row.badge as LocalizedText, locale, options),
        terms: pickLocalized(row.terms as LocalizedText, locale, options),
        imageUrl: row.image_url ?? null,
        ratePlanId: row.rate_plan_id ?? null,
        promoCode: row.promo_code ?? null,
        minNights: row.min_nights ?? null,
        validFrom: row.valid_from ?? null,
        validTo: row.valid_to ?? null,
      }));
  },
);

export const loadWebsiteExtras = cache(
  async (hotelId: string, locale: WebsiteLocale, defaultLocale: WebsiteLocale): Promise<WebsiteExtra[]> => {
    const client = db();
    if (!client) return [];
    const rows = await safeRows(
      client.from("website_extras").select("*").eq("hotel_id", hotelId).eq("active", true).order("sort_order"),
    );
    return rows.map((row: any) => toWebsiteExtra(row, locale, { defaultLocale }));
  },
);

export const loadWebsitePages = cache(
  async (hotelId: string, locale: WebsiteLocale, defaultLocale: WebsiteLocale): Promise<WebsitePage[]> => {
    const client = db();
    if (!client) return [];
    const rows = await safeRows(
      client.from("website_pages").select("*").eq("hotel_id", hotelId).eq("published", true).order("sort_order"),
    );
    const options = { defaultLocale };
    return rows.map((row: any) => ({
      slug: row.slug,
      kind: row.kind ?? "custom",
      title: pickLocalized(row.title as LocalizedText, locale, { ...options, fallback: row.slug }),
      excerpt: pickLocalized(row.excerpt as LocalizedText, locale, options),
      blocks: Array.isArray(row.blocks) ? row.blocks : [],
      heroImageUrl: row.hero_image_url ?? null,
      showInNav: row.show_in_nav === true,
    }));
  },
);

export type WebsiteBookingRecord = {
  reference: string;
  status: string;
  locale: string;
  checkIn: string;
  checkOut: string;
  nights: number;
  rooms: number;
  adults: number;
  childAges: number[];
  guestFirstName: string;
  guestLastName: string;
  guestEmail: string;
  guestPhone: string;
  specialRequests: string | null;
  currency: string;
  roomsTotalCents: number;
  extrasTotalCents: number;
  taxCents: number;
  totalCents: number;
  paymentMode: string;
  paymentStatus: string;
  quote: any;
  roomLines: { roomLabel: string | null; rateLabel: string | null; totalCents: number; adults: number }[];
  extraLines: { label: string; quantity: number; totalCents: number }[];
};

/**
 * Load a booking for the confirmation page. The lookup key is the unguessable
 * public token AND the tenant's hotel id, so one hotel's token can never read
 * another hotel's booking even if a token were leaked.
 */
export async function loadWebsiteBooking(hotelId: string, token: string): Promise<WebsiteBookingRecord | null> {
  const client = db();
  if (!client) return null;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(token)) return null;
  const booking = await safeRow(
    client.from("website_bookings").select("*").eq("hotel_id", hotelId).eq("public_token", token).maybeSingle(),
  );
  if (!booking) return null;
  const [rooms, extras] = await Promise.all([
    safeRows(
      client
        .from("website_booking_rooms")
        .select("room_label, rate_label, total_cents, adults")
        .eq("hotel_id", hotelId)
        .eq("booking_id", booking.id),
    ),
    safeRows(
      client
        .from("website_booking_extras")
        .select("label, quantity, total_cents")
        .eq("hotel_id", hotelId)
        .eq("booking_id", booking.id),
    ),
  ]);
  return {
    reference: booking.reference,
    status: booking.status,
    locale: booking.locale,
    checkIn: booking.check_in,
    checkOut: booking.check_out,
    nights: booking.nights,
    rooms: booking.rooms,
    adults: booking.adults,
    childAges: Array.isArray(booking.child_ages) ? booking.child_ages : [],
    guestFirstName: booking.guest_first_name,
    guestLastName: booking.guest_last_name,
    guestEmail: booking.guest_email,
    guestPhone: booking.guest_phone,
    specialRequests: booking.special_requests ?? null,
    currency: booking.currency,
    roomsTotalCents: booking.rooms_total_cents ?? 0,
    extrasTotalCents: booking.extras_total_cents ?? 0,
    taxCents: booking.tax_cents ?? 0,
    totalCents: booking.total_cents ?? 0,
    paymentMode: booking.payment_mode,
    paymentStatus: booking.payment_status,
    quote: booking.quote ?? {},
    roomLines: rooms.map((row: any) => ({
      roomLabel: row.room_label ?? null,
      rateLabel: row.rate_label ?? null,
      totalCents: row.total_cents ?? 0,
      adults: row.adults ?? 0,
    })),
    extraLines: extras.map((row: any) => ({
      label: row.label,
      quantity: row.quantity ?? 1,
      totalCents: row.total_cents ?? 0,
    })),
  };
}
