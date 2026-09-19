// SEO building blocks for tenant websites: schema.org structured data and the
// small helpers metadata generation needs. PURE — the page passes in the
// resolved config/rooms and gets plain JSON back, so the markup is unit-tested
// instead of hand-written per page.

import type { TenantWebsiteConfig } from "@/lib/website/config";
import type { WebsiteRoom } from "@/lib/website/rooms";

export type JsonLd = Record<string, unknown>;

/** Trim a description to a length search engines actually display. */
export function seoDescription(value: string, max = 160): string {
  const text = value.replace(/\s+/g, " ").trim();
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 1);
  const lastSpace = cut.lastIndexOf(" ");
  return `${(lastSpace > max * 0.6 ? cut.slice(0, lastSpace) : cut).trimEnd()}…`;
}

export function hotelAddressJsonLd(config: TenantWebsiteConfig): JsonLd | undefined {
  const { addressLine, postalCode, city, country } = config.contact;
  if (!addressLine && !city && !country) return undefined;
  return {
    "@type": "PostalAddress",
    ...(addressLine ? { streetAddress: addressLine } : {}),
    ...(postalCode ? { postalCode } : {}),
    ...(city ? { addressLocality: city } : {}),
    ...(country ? { addressCountry: country } : {}),
  };
}

export function buildHotelJsonLd({
  config,
  url,
  description,
  images,
  priceRange,
}: {
  config: TenantWebsiteConfig;
  url: string | null;
  description: string;
  images: string[];
  priceRange?: string | null;
}): JsonLd {
  const address = hotelAddressJsonLd(config);
  const sameAs = Object.values(config.contact.social).filter((link): link is string => Boolean(link));
  return {
    "@context": "https://schema.org",
    "@type": "Hotel",
    name: config.name,
    ...(description ? { description } : {}),
    ...(url ? { url } : {}),
    ...(images.length ? { image: images } : {}),
    ...(address ? { address } : {}),
    ...(config.contact.phone ? { telephone: config.contact.phone } : {}),
    ...(config.contact.email ? { email: config.contact.email } : {}),
    ...(config.starRating ? { starRating: { "@type": "Rating", ratingValue: config.starRating } } : {}),
    ...(config.contact.latitude != null && config.contact.longitude != null
      ? {
          geo: {
            "@type": "GeoCoordinates",
            latitude: config.contact.latitude,
            longitude: config.contact.longitude,
          },
        }
      : {}),
    ...(config.policies.checkInTime ? { checkinTime: config.policies.checkInTime } : {}),
    ...(config.policies.checkOutTime ? { checkoutTime: config.policies.checkOutTime } : {}),
    ...(config.facilities.length
      ? {
          amenityFeature: config.facilities.map((facility) => ({
            "@type": "LocationFeatureSpecification",
            name: facility.code,
            value: true,
          })),
        }
      : {}),
    ...(priceRange ? { priceRange } : {}),
    ...(sameAs.length ? { sameAs } : {}),
  };
}

export function buildRoomJsonLd({
  room,
  config,
  url,
  priceCents,
  currency,
}: {
  room: WebsiteRoom;
  config: TenantWebsiteConfig;
  url: string | null;
  priceCents?: number | null;
  currency?: string;
}): JsonLd {
  return {
    "@context": "https://schema.org",
    "@type": "HotelRoom",
    name: room.name,
    ...(room.description ? { description: seoDescription(room.description, 300) } : {}),
    ...(url ? { url } : {}),
    ...(room.images.length ? { image: room.images.map((image) => image.url) } : {}),
    occupancy: { "@type": "QuantitativeValue", maxValue: room.maxTotal, unitText: "person" },
    ...(room.sizeSqm
      ? { floorSize: { "@type": "QuantitativeValue", value: room.sizeSqm, unitCode: "MTK" } }
      : {}),
    ...(room.amenities.length
      ? {
          amenityFeature: room.amenities.map((amenity) => ({
            "@type": "LocationFeatureSpecification",
            name: amenity,
            value: true,
          })),
        }
      : {}),
    containedInPlace: { "@type": "Hotel", name: config.name },
    ...(priceCents && priceCents > 0
      ? {
          offers: {
            "@type": "Offer",
            price: (priceCents / 100).toFixed(2),
            priceCurrency: currency ?? config.currency,
            availability: "https://schema.org/InStock",
            ...(url ? { url } : {}),
          },
        }
      : {}),
  };
}

export function buildBreadcrumbJsonLd(items: { name: string; url: string | null }[]): JsonLd {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: item.name,
      ...(item.url ? { item: item.url } : {}),
    })),
  };
}

/**
 * FAQPage data. Google shows answered questions directly in the result, which
 * is worth the markup on an arrival/policies page. Entries without both a
 * question and an answer are dropped — an empty acceptedAnswer is invalid.
 */
export function buildFaqJsonLd(entries: { question: string; answer: string }[]): JsonLd {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: entries
      .filter((entry) => entry.question.trim() && entry.answer.trim())
      .map((entry) => ({
        "@type": "Question",
        name: entry.question.trim(),
        acceptedAnswer: { "@type": "Answer", text: entry.answer.trim() },
      })),
  };
}

/**
 * Aggregate guest rating for the hotel's structured data. Returns undefined
 * below a review count Google would ignore anyway, so the markup never claims
 * a rating built from a single voice.
 */
export function buildAggregateRatingJsonLd(
  average: number | null,
  reviewCount: number,
  minimumReviews = 2,
): JsonLd | undefined {
  if (average == null || reviewCount < minimumReviews) return undefined;
  return {
    "@type": "AggregateRating",
    ratingValue: average,
    reviewCount,
    bestRating: 5,
    worstRating: 1,
  };
}
