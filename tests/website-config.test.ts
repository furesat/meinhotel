import test from "node:test";
import assert from "node:assert/strict";
import { buildWebsiteConfig, configText, websiteSlug, WEBSITE_BRAND_DEFAULTS } from "../lib/website/config";

const HOTEL = {
  id: "11111111-1111-1111-1111-111111111111",
  name: "Hotel Ninetales",
  currency: "EUR",
  timezone: "Europe/Istanbul",
  country: "TR",
  legal_name: "Ninetales Turizm A.Ş.",
  legal_address: "Sahil Cad. 12",
  tax_id: "1234567890",
  contact_email: "info@ninetales.example",
  settings: {
    hotelDefinition: {
      profile: { subdomain: "ninetales", description: "Ein Haus am Meer.", starRating: 5, latitude: 36.8, longitude: 30.6 },
      theme: { logoUrl: "https://cdn.example/logo.png", primaryColor: "#123456" },
      general: { defaultLanguage: "tr", checkInTime: "14:00", checkOutTime: "11:00", reservationEmail: "res@ninetales.example" },
      online: { whatsapp: "+90 555 000 11 22" },
    },
  },
};

test("a hotel with no website row still gets a complete website configuration", () => {
  const config = buildWebsiteConfig({ hotel: HOTEL });
  assert.equal(config.slug, "ninetales"); // from the PMS profile subdomain
  assert.equal(config.published, true);
  assert.equal(config.currency, "EUR");
  assert.equal(config.defaultLocale, "tr"); // hotel's PMS default language
  assert.deepEqual(config.locales, ["tr"]);
  assert.equal(config.brand.primaryColor, "#123456");
  assert.equal(config.brand.accentColor, WEBSITE_BRAND_DEFAULTS.accentColor);
  assert.equal(config.brand.logoUrl, "https://cdn.example/logo.png");
  assert.equal(config.contact.email, "res@ninetales.example");
  assert.equal(config.contact.whatsapp, "+90 555 000 11 22");
  assert.equal(config.contact.addressLine, "Sahil Cad. 12");
  assert.equal(config.policies.checkInTime, "14:00");
  assert.equal(config.policies.taxId, "1234567890");
  assert.equal(config.starRating, 5);
  assert.deepEqual(config.paymentModes, []);
  assert.equal(configText(config.content.intro, "tr", config), "Ein Haus am Meer.");
});

test("the website row wins over the PMS derivation, per field", () => {
  const config = buildWebsiteConfig({
    hotel: HOTEL,
    site: {
      slug: "ninetales-resort",
      published: true,
      default_locale: "de",
      locales: ["de", "en", "xx"],
      currency: "TRY",
      brand: { primaryColor: "#0a0a0a", heroImages: [{ url: "https://cdn.example/hero.jpg", alt: { de: "Meerblick" } }] },
      content: { intro: { de: "Willkommen", en: "Welcome" } },
      contact: { phone: "+90 242 000 00 00", social: { instagram: "https://instagram.com/x" } },
      policies: { cancellation: { de: "Kostenfrei bis 14 Tage" }, askAddress: true },
      facilities: [{ code: "spa", name: { de: "Spa", en: "Spa" } }],
      seo: { title: { de: "Ninetales Resort" }, indexable: true },
      payment_modes: ["pay_at_hotel", "deposit"],
      analytics: { ga4: "G-123", junk: 5 },
    },
    domains: [
      { hostname: "Hotel-A.com", is_primary: true, verified: false },
      { hostname: "www.ninetales.example", is_primary: false, verified: true },
    ],
  });

  assert.equal(config.slug, "ninetales-resort");
  assert.equal(config.currency, "TRY");
  assert.deepEqual(config.locales, ["de", "en"]); // unknown locale dropped
  assert.equal(config.defaultLocale, "de");
  assert.equal(config.brand.primaryColor, "#0a0a0a");
  assert.equal(config.brand.heroImages[0].url, "https://cdn.example/hero.jpg");
  assert.equal(config.contact.phone, "+90 242 000 00 00");
  assert.equal(config.contact.social.instagram, "https://instagram.com/x");
  assert.equal(config.policies.askAddress, true);
  assert.equal(configText(config.policies.cancellation, "de", config), "Kostenfrei bis 14 Tage");
  assert.equal(config.facilities[0].code, "spa");
  assert.deepEqual(config.paymentModes, ["pay_at_hotel", "deposit"]);
  assert.deepEqual(config.analytics, { ga4: "G-123" });
  // Only a VERIFIED domain can be canonical.
  assert.equal(config.primaryDomain, "www.ninetales.example");
});

test("an unpublished website is neither published nor indexable", () => {
  const config = buildWebsiteConfig({ hotel: HOTEL, site: { published: false } });
  assert.equal(config.published, false);
  assert.equal(config.seo.indexable, false);
});

test("slug fallback never produces an unusable URL segment", () => {
  assert.equal(websiteSlug("hotel-id", "Not A Slug", "valid-slug"), "valid-slug");
  assert.equal(websiteSlug("hotel-id", null, undefined), "hotel-id");
  assert.equal(websiteSlug("hotel-id", "UPPER"), "upper");
});
