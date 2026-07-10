import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const page = readFileSync("app/page.tsx", "utf8");
const middleware = readFileSync("middleware.ts", "utf8");
const sitemap = readFileSync("app/sitemap.ts", "utf8");

test("Fures Premium landing page is SEO-ready and wired to booking engine", () => {
  assert.match(page, /Fures Premium Zell am See/);
  assert.match(page, /Booking Engine/);
  assert.match(page, /const bookingPath = `\/book\/\$\{hotelSlug\}`/);
  assert.match(page, /application\/ld\+json/);
  assert.match(page, /"@type": "Hotel"/);
  assert.match(page, /alternates: \{ canonical: "\/" \}/);
  assert.match(page, /openGraph:/);
  assert.match(page, /twitter:/);
});

test("Fures Premium generated image assets are referenced with alt text", () => {
  for (const asset of ["alpine-hero", "spa-suite", "ski-summer", "dining"]) {
    assert.match(page, new RegExp(`/fures/${asset}\\.svg`));
    const svg = readFileSync(`public/fures/${asset}.svg`, "utf8");
    assert.match(svg, /<svg/);
  }
  assert.match(page, /alt="Illustration des Fures Premium Mountain Hotels in Zell am See"/);
  assert.match(page, /alt="Premium Restaurant und regionale Küche"/);
});

test("public marketing route is unauthenticated and indexed", () => {
  assert.match(middleware, /pathname === "\/"/);
  assert.match(sitemap, /"\/"/);
});
