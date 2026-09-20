import test from "node:test";
import assert from "node:assert/strict";
import {
  hostnameVariants,
  RESERVED_SUBDOMAIN_LABELS,
  internalWebsitePath,
  isAppHost,
  normalizeHostname,
  parseHostList,
  resolveTenantRoute,
  subdomainSlug,
  type HostRoutingConfig,
} from "../lib/website/hostname";
import { bookingHref, localeAlternates, websiteHref, websiteUrl, WEBSITE_ROUTES } from "../lib/website/urls";
import { buildNav } from "../lib/website/nav";
import { getWebsiteDictionary } from "../lib/website/i18n";

// Mirrors the shipped middleware configuration: the PMS lives on app.fures.tech
// and tenant websites on <slug>.fures.tech, deployed on Netlify.
const CONFIG: HostRoutingConfig = {
  rootDomains: ["fures.tech"],
  appHosts: ["localhost"],
  appSuffixes: [".netlify.app"],
};

test("hostnames are normalized (case, port, trailing dot) or rejected", () => {
  assert.equal(normalizeHostname("Hotel-A.Fures.Tech:3000"), "hotel-a.fures.tech");
  assert.equal(normalizeHostname("www.hotel-a.com."), "www.hotel-a.com");
  assert.equal(normalizeHostname(""), null);
  assert.equal(normalizeHostname("not a host"), null);
  assert.deepEqual(hostnameVariants("www.hotel-a.com"), ["www.hotel-a.com", "hotel-a.com"]);
  assert.deepEqual(parseHostList("A.com, b.com , "), ["a.com", "b.com"]);
});

test("the PMS hosts are never resolved as a tenant website", () => {
  assert.equal(isAppHost("localhost", CONFIG), true);
  assert.equal(isAppHost("fures.tech", CONFIG), true); // bare platform domain
  assert.equal(isAppHost("www.fures.tech", CONFIG), true);
  // The PMS itself — this must hold even when no env var is configured, which is
  // why reserved labels live in code.
  assert.equal(isAppHost("app.fures.tech", CONFIG), true);
  assert.equal(isAppHost("api.fures.tech", CONFIG), true);
  assert.equal(isAppHost("meinhotel.netlify.app", CONFIG), true); // deploy preview
  assert.equal(isAppHost("hotel-a.fures.tech", CONFIG), false);
  assert.equal(isAppHost("www.hotel-a.com", CONFIG), false);
});

test("a platform subdomain yields the tenant slug; reserved and deeper hosts do not", () => {
  assert.equal(subdomainSlug("hotel-a.fures.tech", CONFIG), "hotel-a");
  assert.equal(subdomainSlug("alpin-panorama.fures.tech", CONFIG), "alpin-panorama");
  assert.equal(subdomainSlug("a.b.fures.tech", CONFIG), null);
  for (const reserved of RESERVED_SUBDOMAIN_LABELS) {
    assert.equal(subdomainSlug(`${reserved}.fures.tech`, CONFIG), null, `${reserved} must stay a platform host`);
  }
  assert.equal(subdomainSlug("www.hotel-a.com", CONFIG), null);
});

test("route resolution covers custom domain, subdomain and path slug", () => {
  assert.deepEqual(resolveTenantRoute({ hostname: "www.hotel-a.com", pathname: "/rooms" }, CONFIG), {
    kind: "website",
    tenantKey: "www.hotel-a.com",
    mode: "domain",
    basePath: "",
    pathname: "/rooms",
  });
  assert.deepEqual(resolveTenantRoute({ hostname: "hotel-b.fures.tech", pathname: "/" }, CONFIG), {
    kind: "website",
    tenantKey: "hotel-b",
    mode: "domain",
    basePath: "",
    pathname: "/",
  });
  assert.deepEqual(resolveTenantRoute({ hostname: "localhost", pathname: "/hotel/hotel-c/de/rooms" }, CONFIG), {
    kind: "website",
    tenantKey: "hotel-c",
    mode: "path",
    basePath: "/hotel/hotel-c",
    pathname: "/de/rooms",
  });
  // The PMS itself stays the PMS.
  assert.deepEqual(resolveTenantRoute({ hostname: "localhost", pathname: "/dashboard" }, CONFIG), { kind: "app" });
  assert.deepEqual(resolveTenantRoute({ hostname: "app.fures.tech", pathname: "/reception" }, CONFIG), { kind: "app" });
  assert.deepEqual(resolveTenantRoute({ hostname: null, pathname: "/reception" }, CONFIG), { kind: "app" });
  // A malformed slug is refused rather than guessed.
  assert.deepEqual(resolveTenantRoute({ hostname: "localhost", pathname: "/hotel/../etc/passwd" }, CONFIG), { kind: "app" });
});

test("internal rewrite target keeps the tenant key encoded", () => {
  assert.equal(internalWebsitePath("hotel-a", "/de/rooms"), "/site/hotel-a/de/rooms");
  assert.equal(internalWebsitePath("www.hotel-a.com", "/"), "/site/www.hotel-a.com");
});

test("links carry the base path on the PMS host and drop it on the tenant domain", () => {
  const pathRouting = { basePath: "/hotel/hotel-a", origin: "https://app.example.com", canonicalOrigin: null, mode: "path" as const };
  // Links are written against the canonical route and spelled in the guest's
  // language on the way out (lib/website/routes.ts).
  assert.equal(websiteHref(pathRouting, "de", WEBSITE_ROUTES.rooms), "/hotel/hotel-a/de/zimmer-suiten");
  assert.equal(websiteUrl(pathRouting, "de", "/rooms"), "https://app.example.com/hotel/hotel-a/de/zimmer-suiten");

  const domainRouting = { basePath: "", origin: "https://hotel-a.meinhotel.app", canonicalOrigin: "https://www.hotel-a.com", mode: "domain" as const };
  assert.equal(websiteHref(domainRouting, "en", "/rooms/deluxe"), "/en/rooms-suites/deluxe");
  // Canonical always points at the hotel's own domain.
  assert.equal(websiteUrl(domainRouting, "en", "/rooms"), "https://www.hotel-a.com/en/rooms-suites");
  // Each hreflang alternate is spelled in ITS OWN language — that is the point
  // of localized slugs, and a mixed-language alternate set ranks badly.
  assert.deepEqual(localeAlternates(domainRouting, ["de", "en"], "/rooms"), {
    de: "https://www.hotel-a.com/de/zimmer-suiten",
    en: "https://www.hotel-a.com/en/rooms-suites",
  });
});

test("the booking link carries the stay so dates are never asked twice", () => {
  const routing = { basePath: "/hotel/hotel-a" };
  assert.equal(
    bookingHref(routing, "tr", { checkIn: "2026-08-10", checkOut: "2026-08-13", adults: 2, childAges: [4, 9], rooms: 2 }),
    "/hotel/hotel-a/tr/rezervasyon?check_in=2026-08-10&check_out=2026-08-13&adults=2&children=4%2C9&rooms=2",
  );
  assert.equal(bookingHref(routing, "de", null), "/hotel/hotel-a/de/buchen");
  assert.equal(bookingHref(routing, "de", { roomTypeId: "rt-1" }), "/hotel/hotel-a/de/buchen?room_type=rt-1");
});

test("language links preserve the current room, booking and content page", () => {
  const routing = { basePath: "/hotel/alpin-panorama" };
  for (const path of ["/rooms/alpin-doppelzimmer", "/book", "/offers/alpin-spa-paket", "/wellness", "/p/our-story"]) {
    const nav = buildNav({
      routing,
      locale: "de",
      locales: ["de", "en"],
      dict: getWebsiteDictionary("de"),
      pathname: path,
    });
    const english = nav.localeLinks.find((candidate) => candidate.locale === "en");
    assert.equal(english?.href, websiteHref(routing, "en", path));
    assert.equal(nav.localeLinks.find((candidate) => candidate.locale === "de")?.active, true);
  }
});
