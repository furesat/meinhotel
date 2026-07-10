import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const protectedRoutes = [
  "/dashboard",
  "/reception",
  "/calendar",
  "/reservations",
  "/room-rack",
  "/rooms",
  "/guests",
  "/housekeeping",
  "/settings",
  "/invoices",
  "/payments",
  "/front-cash",
  "/pos",
  "/reports/revenue",
];

test("sitemap lists public marketing and login routes and never protected PMS routes", () => {
  const source = readFileSync("app/sitemap.ts", "utf8");
  assert.match(source, /"\/"/);
  assert.match(source, /"\/login"/);
  for (const route of protectedRoutes) {
    assert.doesNotMatch(
      source,
      new RegExp(`['\"]${route.replace(/\//g, "\\/")}['\"]`),
    );
  }
});
