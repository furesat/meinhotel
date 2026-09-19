import test from "node:test";
import assert from "node:assert/strict";
import { buildBreadcrumbJsonLd, buildHotelJsonLd, buildRoomJsonLd, seoDescription } from "../lib/website/seo";
import { buildWebsiteConfig } from "../lib/website/config";
import { buildWebsiteRooms } from "../lib/website/rooms";
import { createRateLimiter, clientKey } from "../lib/website/rate-limit";
import { WEBSITE_EVENTS, trackWebsiteEvent } from "../lib/website/analytics";
import { buildNav } from "../lib/website/nav";
import { getWebsiteDictionary } from "../lib/website/i18n";

const config = buildWebsiteConfig({
  hotel: {
    id: "hotel-1",
    name: "Hotel Ninetales",
    currency: "EUR",
    timezone: "Europe/Istanbul",
    country: "TR",
    legal_address: "Sahil Cad. 12",
    settings: { hotelDefinition: { profile: { starRating: 5, latitude: 36.8, longitude: 30.6 }, general: { checkInTime: "14:00" } } },
  },
  site: { contact: { city: "Antalya", postalCode: "07000", phone: "+90 242", social: { instagram: "https://instagram.com/x" } } },
});

test("hotel structured data carries the facts Google needs, and nothing invented", () => {
  const jsonLd = buildHotelJsonLd({ config, url: "https://hotel.example/de", description: "Ein Haus am Meer.", images: ["https://cdn/x.jpg"] });
  assert.equal(jsonLd["@type"], "Hotel");
  assert.equal(jsonLd.name, "Hotel Ninetales");
  assert.equal(jsonLd.url, "https://hotel.example/de");
  assert.deepEqual(jsonLd.address, {
    "@type": "PostalAddress",
    streetAddress: "Sahil Cad. 12",
    postalCode: "07000",
    addressLocality: "Antalya",
    addressCountry: "TR",
  });
  assert.deepEqual(jsonLd.starRating, { "@type": "Rating", ratingValue: 5 });
  assert.deepEqual(jsonLd.sameAs, ["https://instagram.com/x"]);
  assert.equal(jsonLd.checkinTime, "14:00");
  assert.equal("priceRange" in jsonLd, false); // no price is claimed without a quote
});

test("room structured data only advertises a price when one was calculated", () => {
  const [room] = buildWebsiteRooms({
    roomTypes: [{ id: "rt-1", name: "Deluxe", max_total: 3, active: true }],
    content: [{ room_type_id: "rt-1", amenities: [{ de: "WLAN" }], size_sqm: 30 }],
    locale: "de",
    defaultLocale: "de",
  });
  const without = buildRoomJsonLd({ room, config, url: "https://hotel.example/de/rooms/deluxe" });
  assert.equal("offers" in without, false);
  const withPrice = buildRoomJsonLd({ room, config, url: null, priceCents: 45_000, currency: "EUR" });
  assert.deepEqual(withPrice.offers, {
    "@type": "Offer",
    price: "450.00",
    priceCurrency: "EUR",
    availability: "https://schema.org/InStock",
  });
  assert.deepEqual(withPrice.occupancy, { "@type": "QuantitativeValue", maxValue: 3, unitText: "person" });
});

test("breadcrumbs are ordered and descriptions are trimmed to a displayable length", () => {
  const crumbs = buildBreadcrumbJsonLd([
    { name: "Hotel", url: "https://hotel.example/de" },
    { name: "Zimmer", url: null },
  ]);
  const items = crumbs.itemListElement as { position: number; name: string; item?: string }[];
  assert.deepEqual(items.map((item) => item.position), [1, 2]);
  assert.equal("item" in items[1], false);

  const long = "Wort ".repeat(80);
  const trimmed = seoDescription(long);
  assert.ok(trimmed.length <= 160);
  assert.match(trimmed, /…$/);
  assert.equal(seoDescription("  short   text "), "short text");
});

test("navigation is precomputed data, with a language switch per published locale", () => {
  const nav = buildNav({
    routing: { basePath: "/hotel/ninetales" },
    locale: "de",
    locales: ["de", "en"],
    dict: getWebsiteDictionary("de"),
    pathname: "/rooms",
  });
  assert.equal(nav.bookHref, "/hotel/ninetales/de/buchen");
  assert.ok(nav.items.every((item) => item.href.startsWith("/hotel/ninetales/de/")));
  // The language switch keeps the guest on the SAME page, spelled in the other
  // language — not back at the home page.
  assert.deepEqual(nav.localeLinks, [
    { locale: "de", href: "/hotel/ninetales/de/zimmer-suiten", active: true },
    { locale: "en", href: "/hotel/ninetales/en/rooms-suites", active: false },
  ]);
});

test("public endpoints are throttled per client and the window releases again", () => {
  const limiter = createRateLimiter({ limit: 2, windowMs: 1000 });
  assert.equal(limiter.check("a", 0).allowed, true);
  assert.equal(limiter.check("a", 100).allowed, true);
  assert.equal(limiter.check("a", 200).allowed, false); // third call in the window
  assert.equal(limiter.check("b", 200).allowed, true); // a different client is unaffected
  assert.equal(limiter.check("a", 1200).allowed, true); // window rolled over
  limiter.reset("a");
  assert.equal(limiter.check("a", 1300).remaining, 1);

  const headers = new Map([["x-forwarded-for", "203.0.113.5, 70.41.3.18"]]);
  assert.equal(clientKey({ get: (name) => headers.get(name) ?? null }, "book"), "book:203.0.113.5");
  assert.equal(clientKey({ get: () => null }, "book"), "book:unknown");
});

test("analytics is provider agnostic and never throws without a provider", () => {
  assert.deepEqual([...WEBSITE_EVENTS], [
    "booking_search",
    "room_view",
    "rate_selected",
    "extras_selected",
    "booking_started",
    "booking_completed",
    "booking_abandoned",
  ]);
  // On the server there is no window: the call is a no-op rather than an error.
  assert.doesNotThrow(() => trackWebsiteEvent("booking_search", { hotelId: "h" }));
});
