import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// The first live tenant website (demo@fures.tech) is seeded by a migration. It
// must add WEBSITE content only: rooms, prices and availability stay the PMS's.
const SEED = readFileSync("supabase/migrations/20260919120000_demo_hotel_website_seed.sql", "utf8");

test("the demo hotel is resolved from the demo user, never from a hardcoded id", () => {
  assert.match(SEED, /lower\(u\.email\) = 'demo@fures\.tech'/);
  assert.match(SEED, /join auth\.users u on u\.id = hm\.user_id/);
  // A hardcoded tenant UUID would break every other environment.
  assert.equal(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i.test(SEED), false);
  // Missing demo user → notice and return, never an exception or a wrong tenant.
  assert.match(SEED, /if v_hotel_id is null then[\s\S]{0,200}return;/);
});

test("website content attaches to the hotel's EXISTING room types and rate plans", () => {
  // Room marketing content is joined to room_types by the PMS code.
  assert.match(SEED, /join public\.room_types rt on rt\.hotel_id = v_hotel_id and rt\.code = c\.code and rt\.active/);
  for (const code of ["STD", "COM", "DEL", "JSU", "PAN"]) {
    assert.match(SEED, new RegExp(`'${code}'`), `room type ${code} is not covered`);
  }
  // Offers are bound to real rate plans by code.
  assert.match(SEED, /join public\.rate_plans rp on rp\.hotel_id = v_hotel_id and rp\.code = o\.plan_code and rp\.active/);
  for (const plan of ["SAVER", "WELLNESS", "FAMILY"]) {
    assert.match(SEED, new RegExp(`'${plan}'`), `offer for plan ${plan} is missing`);
  }
});

test("the seed never writes PMS inventory, pricing or reservations", () => {
  for (const table of ["room_types", "rooms", "room_categories", "rate_plans", "rate_calendar", "reservations", "guests"]) {
    assert.equal(
      new RegExp(`insert into public\\.${table}\\b`, "i").test(SEED),
      false,
      `the website seed must not insert into public.${table}`,
    );
  }
  // The one PMS write is a guarded fallback for the notification recipient.
  assert.match(SEED, /update public\.hotels[\s\S]{0,200}contact_email is null or contact_email = ''/);
});

test("re-running the seed keeps whatever the hotel edited in the meantime", () => {
  // Comment lines mention the rule; only executable SQL counts.
  const sql = SEED.split("\n")
    .filter((line) => !line.trim().startsWith("--"))
    .join("\n");
  const inserts = sql.match(/insert into public\.website_[a-z_]+/g) ?? [];
  assert.ok(inserts.length >= 5, "expected the website tables to be seeded");
  const conflictClauses = sql.match(/on conflict[^\n]*do nothing/g) ?? [];
  assert.equal(conflictClauses.length, inserts.length, "every seed insert must be idempotent");
});

test("all three website languages are seeded for guest-facing content", () => {
  for (const locale of ["de", "en", "tr"]) {
    const occurrences = SEED.split(`'${locale}',`).length - 1;
    assert.ok(occurrences > 20, `locale ${locale} looks under-translated (${occurrences} strings)`);
  }
  assert.match(SEED, /array\['de','en','tr'\]::text\[\]/);
});

test("the platform hostname is seeded unverified until DNS is live", () => {
  assert.match(SEED, /insert into public\.website_domains[\s\S]{0,200}'alpin-panorama\.fures\.tech', false, false/);
});

test("Netlify serves the PMS and every tenant website from one deploy", () => {
  const netlify = readFileSync("netlify.toml", "utf8");
  assert.match(netlify, /command = "npm run build"/);
  assert.match(netlify, /publish = "\.next"/);
  // The host decides the tenant, so responses must vary by Host.
  assert.match(netlify, /Vary = "Host, Accept-Language"/);
  // A static export or SPA catch-all would silently kill SSR, middleware and
  // Server Actions — the whole tenant routing lives there.
  assert.equal(/\/\* +\/index\.html/.test(netlify), false);
});

test("the Next.js runtime is pinned, not left to auto-detection", () => {
  // Regression guard: a deploy without the runtime published .next as plain
  // static files and every route answered "Page not found" (deploy 6aaeec3d,
  // plugin_state "none", zero functions).
  const netlify = readFileSync("netlify.toml", "utf8");
  assert.match(netlify, /\[\[plugins\]\]/);
  assert.match(netlify, /package = "@netlify\/plugin-nextjs"/);

  const pkg = JSON.parse(readFileSync("package.json", "utf8")) as {
    devDependencies?: Record<string, string>;
    dependencies?: Record<string, string>;
  };
  const pinned = pkg.devDependencies?.["@netlify/plugin-nextjs"] ?? pkg.dependencies?.["@netlify/plugin-nextjs"];
  assert.ok(pinned, "@netlify/plugin-nextjs must be installed so the build cannot skip the runtime");
  assert.match(pinned, /^\d+\.\d+\.\d+$/, "pin an exact runtime version");
});
