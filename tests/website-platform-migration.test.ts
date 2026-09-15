import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

// Machine-checked facts about the website platform migration. The owner applies
// migrations by hand, so the guarantees below (tenant scoping, same-hotel FKs,
// RLS, reuse of the atomic booking function) must be visible in the file itself.
const MIGRATION_FILE = "20260915120000_hotel_website_platform.sql";
const SQL = readFileSync(`supabase/migrations/${MIGRATION_FILE}`, "utf8");

const WEBSITE_TABLES = [
  "website_sites",
  "website_domains",
  "website_room_content",
  "website_media",
  "website_pages",
  "website_offers",
  "website_extras",
  "website_bookings",
  "website_booking_rooms",
  "website_booking_extras",
];

test("the migration file exists in the migrations directory", () => {
  assert.ok(readdirSync("supabase/migrations").includes(MIGRATION_FILE));
});

test("every website table is tenant scoped and RLS protected", () => {
  for (const table of WEBSITE_TABLES) {
    assert.match(SQL, new RegExp(`create table if not exists public\\.${table}\\b`), `${table} is not created idempotently`);
    assert.match(
      SQL,
      new RegExp(`create table if not exists public\\.${table}[\\s\\S]{0,400}hotel_id uuid not null references public\\.hotels`),
      `${table} is missing its hotel_id tenant column`,
    );
  }
  // RLS + member policies are applied to all of them in one guarded loop.
  for (const table of WEBSITE_TABLES) {
    assert.match(SQL, new RegExp(`'${table}'`), `${table} is not in the RLS loop`);
  }
  assert.match(SQL, /enable row level security/);
  assert.match(SQL, /public\.is_hotel_member\(hotel_id\)/);
});

test("cross-tenant references use same-hotel composite foreign keys", () => {
  const composites = [
    ["website_room_content", "room_types"],
    ["website_media", "room_types"],
    ["website_offers", "rate_plans"],
    ["website_booking_rooms", "reservations"],
    ["website_booking_extras", "website_extras"],
  ];
  for (const [table, target] of composites) {
    assert.match(
      SQL,
      new RegExp(`ALTER TABLE public\\.${table}[\\s\\S]{0,200}FOREIGN KEY \\(hotel_id, [a-z_]+\\) REFERENCES public\\.${target} \\(hotel_id, id\\)`),
      `${table} → ${target} is not a same-hotel composite FK`,
    );
  }
});

test("a hostname can only ever resolve to one tenant", () => {
  assert.match(SQL, /create unique index if not exists website_domains_hostname_uidx\s+on public\.website_domains\(lower\(hostname\)\)/);
  assert.match(SQL, /create unique index if not exists website_sites_slug_uidx\s+on public\.website_sites\(lower\(slug\)\)/);
});

test("the booking RPC reuses the atomic PMS booking function instead of re-implementing it", () => {
  assert.match(SQL, /create or replace function public\.create_website_booking/);
  assert.match(SQL, /v_reservation_id := public\.create_public_booking\(/);
  // No second reservation/guest insert path may exist in the website layer.
  assert.equal(/insert into public\.reservations/i.test(SQL), false);
  assert.equal(/insert into public\.guests/i.test(SQL), false);
  assert.match(SQL, /security definer/);
  assert.match(SQL, /set search_path = public, pg_temp/);
});

test("a repeated submit returns the original booking instead of a second one", () => {
  assert.match(SQL, /create unique index if not exists website_bookings_idempotency_uidx/);
  assert.match(SQL, /'duplicate', true/);
});

test("only the service role may call the public booking function", () => {
  assert.match(SQL, /revoke all on function public\.create_website_booking\(/);
  assert.match(SQL, /grant execute on function public\.create_website_booking\(/);
  assert.match(SQL, /rolname = 'service_role'/);
});

test("the confirmation lookup key is unguessable and unique", () => {
  assert.match(SQL, /public_token uuid not null default gen_random_uuid\(\)/);
  assert.match(SQL, /constraint website_bookings_token_key unique \(public_token\)/);
});

test("the website booking action writes reservations ONLY through the RPC", () => {
  const action = readFileSync("server/actions/website-booking.ts", "utf8");
  assert.match(action, /db\.rpc\("create_website_booking"/);
  assert.equal(/\.from\("reservations"\)[\s\S]{0,80}\.insert/.test(action), false);
  assert.equal(/\.from\("guests"\)[\s\S]{0,80}\.insert/.test(action), false);
  // Availability and price are recomputed before the write, every time.
  assert.match(action, /searchBookingOptions\(/);
  assert.match(action, /bookingWindowIssueDetail\(/);
});
