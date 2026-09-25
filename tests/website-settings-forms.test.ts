import test from "node:test";
import assert from "node:assert/strict";
import {
  WEBSITE_SETTINGS_CATALOG,
  formValues,
  parseWebsiteExtra,
  parseWebsiteGroup,
  parseWebsiteRoomContent,
  websiteGroup,
} from "../lib/validations/website-settings";
import { getWebsiteSettingsStrings } from "../lib/website-settings-i18n";
import { WEBSITE_LOCALES } from "../lib/website/locale";

test("the catalog covers every editable website group exactly once", () => {
  const keys = WEBSITE_SETTINGS_CATALOG.map((group) => group.key);
  assert.deepEqual(keys, ["site", "brand", "content", "contact", "policies", "seo"]);
  assert.equal(new Set(keys).size, keys.length);
  // Only the "site" group writes real columns; everything else is one JSONB column.
  assert.deepEqual(
    WEBSITE_SETTINGS_CATALOG.filter((group) => group.target === "columns").map((group) => group.key),
    ["site"],
  );
  assert.equal(websiteGroup("nope"), null);
});

test("the site group validates the slug, the languages and the currency", () => {
  const base = {
    slug: "Alpin-Panorama",
    published: "on",
    default_locale: "de",
    locales: ["de", "en"],
    currency: "eur",
    payment_modes: ["pay_at_hotel"],
  };
  const ok = parseWebsiteGroup("site", formValues(base));
  assert.equal(ok.ok, true);
  assert.deepEqual(ok.ok && ok.value, {
    slug: "alpin-panorama", // normalized
    published: true,
    default_locale: "de",
    locales: ["de", "en"],
    currency: "EUR",
    payment_modes: ["pay_at_hotel"],
  });

  // A default language the tenant does not publish would render an empty site.
  const mismatch = parseWebsiteGroup("site", formValues({ ...base, default_locale: "tr" }));
  assert.deepEqual(mismatch, { ok: false, field: "default_locale", error: "invalid_locale" });

  assert.deepEqual(parseWebsiteGroup("site", formValues({ ...base, locales: [] })), {
    ok: false,
    field: "locales",
    error: "empty_locales",
  });
  assert.deepEqual(parseWebsiteGroup("site", formValues({ ...base, slug: "not a slug" })), {
    ok: false,
    field: "slug",
    error: "invalid_slug",
  });
  assert.deepEqual(parseWebsiteGroup("site", formValues({ ...base, currency: "euro" })), {
    ok: false,
    field: "currency",
    error: "invalid_currency",
  });
  assert.deepEqual(parseWebsiteGroup("site", formValues({ ...base, payment_modes: ["bitcoin"] })), {
    ok: false,
    field: "payment_modes",
    error: "invalid_payment_mode",
  });
  // An unchecked toggle simply is not submitted.
  const unpublished = parseWebsiteGroup("site", formValues({ ...base, published: undefined }));
  assert.equal(unpublished.ok && unpublished.value.published, false);
});

test("localized fields become {de,en,tr} objects and empty ones become null", () => {
  const parsed = parseWebsiteGroup(
    "content",
    formValues({ "tagline.de": " Bergluft ", "tagline.en": "Mountain air", "intro.de": "", "about.tr": "Hakkımızda" }),
  );
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;
  assert.deepEqual(parsed.value.tagline, { de: "Bergluft", en: "Mountain air" });
  assert.equal(parsed.value.intro, null);
  assert.deepEqual(parsed.value.about, { tr: "Hakkımızda" });
});

test("colors, times and e-mails are rejected before they reach the database", () => {
  assert.deepEqual(parseWebsiteGroup("brand", formValues({ primaryColor: "green" })), {
    ok: false,
    field: "primaryColor",
    error: "invalid_color",
  });
  assert.deepEqual(parseWebsiteGroup("policies", formValues({ checkInTime: "15 Uhr" })), {
    ok: false,
    field: "checkInTime",
    error: "invalid_time",
  });
  assert.deepEqual(parseWebsiteGroup("contact", formValues({ email: "not-an-email" })), {
    ok: false,
    field: "email",
    error: "invalid_email",
  });
  const contact = parseWebsiteGroup("contact", formValues({ "social.instagram": "https://instagram.com/x", latitude: "47,8095" }));
  assert.equal(contact.ok, true);
  if (!contact.ok) return;
  // Nested keys become nested objects; a comma decimal is accepted.
  assert.deepEqual(contact.value.social, {
    instagram: "https://instagram.com/x",
    facebook: null,
    x: null,
    tripadvisor: null,
    youtube: null,
  });
  assert.equal(contact.value.latitude, 47.8095);
});

test("room content lists are translated line by line and keep PMS ownership", () => {
  const parsed = parseWebsiteRoomContent(
    formValues({
      room_type_id: "ce29b1e0-fa9f-4c13-96e4-b7f1206c95ad",
      slug: "Alpin-Doppelzimmer",
      "title.de": "Alpin Doppelzimmer",
      "amenities.de": "WLAN\nBalkon\n",
      "amenities.en": "Wi-Fi\nBalcony",
      "amenities.tr": "Wi-Fi",
      size_sqm: "26",
      bed_setup: "Doppelbett",
      published: "on",
      sort_order: "2",
    }),
  );
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;
  assert.equal(parsed.value.slug, "alpin-doppelzimmer");
  assert.deepEqual(parsed.value.amenities, [
    { de: "WLAN", en: "Wi-Fi", tr: "Wi-Fi" },
    { de: "Balkon", en: "Balcony" },
  ]);
  assert.equal(parsed.value.size_sqm, 26);
  assert.equal(parsed.value.published, true);
  assert.equal(parsed.value.sort_order, 2);
  // No capacity/price field can be written from here — those stay in the PMS.
  for (const forbidden of ["max_adults", "max_total", "price_cents", "base_price_cents"]) {
    assert.equal(forbidden in parsed.value, false);
  }

  assert.deepEqual(parseWebsiteRoomContent(formValues({ room_type_id: "nope", slug: "x" })), {
    ok: false,
    field: "room_type_id",
    error: "invalid_room_type",
  });
});

test("extra prices are entered in euros and stored as cents", () => {
  const parsed = parseWebsiteExtra(
    formValues({
      code: "spa day",
      "name.de": "Spa",
      pricing_mode: "per_person",
      price: "35,50",
      max_quantity: "6",
      active: "on",
      sort_order: "1",
    }),
  );
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;
  assert.equal(parsed.value.code, "SPA_DAY");
  assert.equal(parsed.value.price_cents, 3550);
  assert.equal(parsed.value.max_quantity, 6);
  assert.equal(parsed.value.active, true);

  assert.deepEqual(parseWebsiteExtra(formValues({ code: "X", price: "-1" })), {
    ok: false,
    field: "price",
    error: "invalid_number",
  });
});

test("every catalog field and locale has a label in every PMS language", () => {
  const fieldKeys = WEBSITE_SETTINGS_CATALOG.flatMap((group) => group.fields.map((field) => field.key));
  for (const language of ["de", "en", "tr"] as const) {
    const strings = getWebsiteSettingsStrings(language);
    for (const key of fieldKeys) {
      const value = (strings.fields as Record<string, string>)[key];
      assert.ok(value && value.trim().length > 0, `${language}: label missing for ${key}`);
    }
    for (const group of WEBSITE_SETTINGS_CATALOG) {
      assert.ok((strings.groups as Record<string, string>)[group.key], `${language}: group label missing for ${group.key}`);
    }
    for (const locale of WEBSITE_LOCALES) assert.ok(locale.length === 2);
  }
});

test("until a payment provider exists only 'pay at hotel' is stored", () => {
  const parsed = parseWebsiteGroup("site", formValues({ ...siteBaseForPayments(), payment_modes: ["pay_at_hotel", "deposit", "prepaid"] }));
  assert.equal(parsed.ok, true);
  assert.deepEqual(parsed.ok && parsed.value.payment_modes, ["pay_at_hotel"]);
  const onlyDeposit = parseWebsiteGroup("site", formValues({ ...siteBaseForPayments(), payment_modes: ["deposit"] }));
  assert.deepEqual(onlyDeposit.ok && onlyDeposit.value.payment_modes, ["pay_at_hotel"]);
});

function siteBaseForPayments() {
  return { slug: "alpin-panorama", published: "on", default_locale: "de", locales: ["de"], currency: "EUR" };
}
