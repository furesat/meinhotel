import test from "node:test";
import assert from "node:assert/strict";
import {
  negotiateLocale,
  normalizeLocales,
  pickLocalized,
  pickLocalizedList,
  resolveLocale,
  websiteIntlTag,
  WEBSITE_LOCALES,
} from "../lib/website/locale";

test("a tenant's locale list is narrowed to supported locales, default first", () => {
  assert.deepEqual(normalizeLocales(["en", "de", "xx"], "en"), { locales: ["en", "de"], defaultLocale: "en" });
  // A default the tenant does not publish cannot be served: the published list wins.
  assert.deepEqual(normalizeLocales(["en"], "de"), { locales: ["en"], defaultLocale: "en" });
  assert.deepEqual(normalizeLocales(["en", "de"], "de"), { locales: ["de", "en"], defaultLocale: "de" });
  assert.deepEqual(normalizeLocales(null, "tr"), { locales: ["tr"], defaultLocale: "tr" });
  assert.deepEqual(normalizeLocales([], "xx" as never), { locales: ["de"], defaultLocale: "de" });
});

test("a requested locale the tenant does not publish falls back to its default", () => {
  assert.equal(resolveLocale("en", ["de", "en"], "de"), "en");
  assert.equal(resolveLocale("tr", ["de", "en"], "de"), "de");
  assert.equal(resolveLocale(undefined, ["en"], "de"), "en");
});

test("Accept-Language is a hint, limited to what the tenant publishes", () => {
  assert.equal(negotiateLocale("tr-TR,tr;q=0.9,en;q=0.8", ["de", "en", "tr"], "de"), "tr");
  assert.equal(negotiateLocale("fr-FR,fr;q=0.9,en;q=0.8", ["de", "en"], "de"), "en");
  assert.equal(negotiateLocale(null, ["de", "en"], "de"), "de");
  assert.equal(negotiateLocale("tr", ["de", "en"], "en"), "en");
});

test("localized values fall back instead of rendering nothing", () => {
  const value = { de: "Zimmer", en: "", tr: "Oda" };
  assert.equal(pickLocalized(value, "de", {}), "Zimmer");
  assert.equal(pickLocalized(value, "en", { defaultLocale: "tr" }), "Oda"); // empty translation skipped
  assert.equal(pickLocalized("plain string", "en", {}), "plain string");
  assert.equal(pickLocalized(null, "en", { fallback: "Room" }), "Room");
  assert.equal(pickLocalized({ fr: "Chambre" }, "de", {}), "Chambre"); // any translation beats nothing
  assert.deepEqual(pickLocalizedList([{ de: "WLAN" }, "Balkon", { de: "" }], "de", {}), ["WLAN", "Balkon"]);
});

test("every supported locale has a usable Intl tag", () => {
  for (const locale of WEBSITE_LOCALES) {
    assert.equal(Intl.getCanonicalLocales(websiteIntlTag(locale)).length, 1);
  }
});
