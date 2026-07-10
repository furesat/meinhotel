import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { FURES_PREMIUM_DEMO } from "../lib/hotel-website/demo";

test("Fures Premium demo website is wired to same-domain booking engine", () => {
  assert.equal(FURES_PREMIUM_DEMO.slug, "fures-premium");
  assert.equal(FURES_PREMIUM_DEMO.rooms, 60);
  assert.match(FURES_PREMIUM_DEMO.location, /Zell am See/);

  const page = readFileSync("app/hotel/[slug]/page.tsx", "utf8");
  assert.match(page, /const bookingPath = `\/book\/\$\{hotel\.slug\}`/);
  assert.match(page, /application\/ld\+json/);
  assert.match(page, /@type": "Hotel"/);
});

test("public demo hotel route is included in sitemap", () => {
  const sitemap = readFileSync("app/sitemap.ts", "utf8");
  assert.match(sitemap, /\/hotel\/fures-premium/);
});

test("PMS booking engine settings exposes hotel website entry link", () => {
  const settings = readFileSync("components/settings/booking-engine.tsx", "utf8");
  assert.match(settings, /const websitePath = `\/hotel\/\$\{slug\}`/);
  assert.match(settings, /Hotel website entry/);
  assert.match(settings, /Hotel sitesini aç/);
});
