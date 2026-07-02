import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const packageJson = JSON.parse(readFileSync("package.json", "utf8")) as {
  scripts?: Record<string, string>;
};

function includesAll(source: string, terms: string[]) {
  for (const term of terms) assert.match(source, new RegExp(term, "i"), `Missing ${term}`);
}

test("demo setup docs cover the full safe hotel-to-checkout workflow", () => {
  const doc = readFileSync("docs/DEMO_SETUP.md", "utf8");
  includesAll(doc, [
    "Supabase project",
    "migrations",
    "normal authenticated",
    "service-role",
    "Create the hotel tenant",
    "room categories",
    "Rooms",
    "products",
    "payment methods",
    "Create a reservation",
    "Assign an available room",
    "Check in",
    "guest card",
    "post a charge",
    "Record a payment",
    "Check out",
    "Dashboard",
    "Room Rack",
    "Housekeeping",
    "reports",
  ]);
});

test("README links both demo setup and operational demo flow docs", () => {
  const readme = readFileSync("README.md", "utf8");
  assert.match(readme, /docs\/DEMO_SETUP\.md/);
  assert.match(readme, /docs\/DEMO_FLOW\.md/);
});

test("demo-critical npm scripts remain present and mapped to real commands", () => {
  const scripts = packageJson.scripts ?? {};
  assert.equal(scripts.test, "tsx --test tests/*.test.ts");
  assert.equal(scripts.typecheck, "tsc --noEmit");
  assert.equal(scripts.lint, "eslint .");
  assert.equal(scripts.build, "next build");
  assert.equal(scripts.dev, "next dev");
});

test("hotel default seed remains tenant-scoped, best-effort, and without service-role usage", () => {
  const seed = readFileSync("server/seed-hotel-defaults.ts", "utf8");
  assert.match(seed, /hotel_id: hotelId/);
  assert.match(seed, /Best-effort/);
  assert.match(seed, /getCountryDefaults/);
  assert.match(seed, /defaults\.products/);
  assert.match(seed, /defaults\.paymentMethods/);
  assert.doesNotMatch(seed, /service[_-]?role/i);
});
