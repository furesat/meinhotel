import test from "node:test";
import assert from "node:assert/strict";
import {
  hostnameVariants,
  internalWebsitePath,
  isAppHost,
  normalizeHostname,
  parseHostList,
  resolveTenantRoute,
  subdomainSlug,
  type HostRoutingConfig,
} from "../lib/website/hostname";
import { bookingHref, localeAlternates, websiteHref, websiteUrl, WEBSITE_ROUTES } from "../lib/website/urls";

const CONFIG: HostRoutingConfig = {
  rootDomains: ["meinhotel.app"],
  appHosts: ["localhost", "app.meinhotel.app", "app.fures.tech"],
  appSuffixes: [".vercel.app", ".netlify.app"],
};

test("hostnames are normalized (case, port, trailing dot) or rejected", () => {
  assert.equal(normalizeHostname("Hotel-A.MeinHotel.app:3000"), "hotel-a.meinhotel.app");
  assert.equal(normalizeHostname("www.hotel-a.com."), "www.hotel-a.com");
  assert.equal(normalizeHostname(""), null);
  assert.equal(normalizeHostname("not a host"), null);
  assert.deepEqual(hostnameVariants("www.hotel-a.com"), ["www.hotel-a.com", "hotel-a.com"]);
  assert.deepEqual(parseHostList("A.com, b.com , "), ["a.com", "b.com"]);
});

test("the PMS hosts are never resolved as a tenant website", () => {
  assert.equal(isAppHost("localhost", CONFIG), true);
  assert.equal(isAppHost("meinhotel.app", CONFIG), true); // bare platform domain
  assert.equal(isAppHost("www.meinhotel.app", CONFIG), true);
  assert.equal(isAppHost("meinhotel.vercel.app", CONFIG), true);
  assert.equal(isAppHost("app.fures.tech", CONFIG), true);
  assert.equal(isAppHost("meinhotel.netlify.app", CONFIG), true);
  assert.equal(isAppHost("hotel-a.meinhotel.app", CONFIG), false);
  assert.equal(isAppHost("www.hotel-a.com", CONFIG), false);
});

test("a platform subdomain yields the tenant slug, deeper or www hosts do not", () => {
  assert.equal(subdomainSlug("hotel-a.meinhotel.app", CONFIG), "hotel-a");
  assert.equal(subdomainSlug("a.b.meinhotel.app", CONFIG), null);
  assert.equal(subdomainSlug("www.meinhotel.app", CONFIG), null);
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
  assert.deepEqual(resolveTenantRoute({ hostname: "hotel-b.meinhotel.app", pathname: "/" }, CONFIG), {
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
  assert.deepEqual(resolveTenantRoute({ hostname: "app.fures.tech", pathname: "/login" }, CONFIG), { kind: "app" });
  assert.deepEqual(resolveTenantRoute({ hostname: "meinhotel.netlify.app", pathname: "/dashboard" }, CONFIG), { kind: "app" });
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
  assert.equal(websiteHref(pathRouting, "de", WEBSITE_ROUTES.rooms), "/hotel/hotel-a/de/rooms");
  assert.equal(websiteUrl(pathRouting, "de", "/rooms"), "https://app.example.com/hotel/hotel-a/de/rooms");

  const domainRouting = { basePath: "", origin: "https://hotel-a.meinhotel.app", canonicalOrigin: "https://www.hotel-a.com", mode: "domain" as const };
  assert.equal(websiteHref(domainRouting, "en", "/rooms/deluxe"), "/en/rooms/deluxe");
  // Canonical always points at the hotel's own domain.
  assert.equal(websiteUrl(domainRouting, "en", "/rooms"), "https://www.hotel-a.com/en/rooms");
  assert.deepEqual(localeAlternates(domainRouting, ["de", "en"], "/rooms"), {
    de: "https://www.hotel-a.com/de/rooms",
    en: "https://www.hotel-a.com/en/rooms",
  });
});

test("the booking link carries the stay so dates are never asked twice", () => {
  const routing = { basePath: "/hotel/hotel-a" };
  assert.equal(
    bookingHref(routing, "tr", { checkIn: "2026-08-10", checkOut: "2026-08-13", adults: 2, childAges: [4, 9], rooms: 2 }),
    "/hotel/hotel-a/tr/book?check_in=2026-08-10&check_out=2026-08-13&adults=2&children=4%2C9&rooms=2",
  );
  assert.equal(bookingHref(routing, "de", null), "/hotel/hotel-a/de/book");
  assert.equal(bookingHref(routing, "de", { roomTypeId: "rt-1" }), "/hotel/hotel-a/de/book?room_type=rt-1");
});
