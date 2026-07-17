/* eslint-disable @typescript-eslint/no-explicit-any */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { publicBookingSchema } from "../lib/booking/booking-input";
import { resolveBookingHotel } from "../lib/booking/resolve-hotel";
import { searchBookingOptions } from "../lib/booking/search";
import { readOnlineBookingSettings } from "../lib/booking/settings";

// ── A tiny chainable mock of the Supabase query builder. Rows are filtered by
//    the .eq/.in/.lt/.gt/.gte calls the code actually uses; hotel_id filters are
//    recorded so we can prove every read is scoped to a single tenant.
type Row = Record<string, any>;
function matchEq(row: Row, col: string, val: unknown): boolean {
  if (col.includes("->")) {
    const path = col.replace(/->>/g, ".").replace(/->/g, ".").split(".").filter(Boolean);
    let cur: any = row;
    for (const key of path) cur = cur?.[key];
    return cur === val;
  }
  return row[col] === val;
}
function makeDb(tables: Record<string, Row[]>) {
  const hotelIdsSeen: string[] = [];
  function builder(table: string) {
    const preds: Array<(r: Row) => boolean> = [];
    let limit: number | null = null;
    const applied = () => {
      let out = (tables[table] ?? []).filter((r) => preds.every((p) => p(r)));
      if (limit != null) out = out.slice(0, limit);
      return out;
    };
    const api: any = {
      select: () => api,
      order: () => api,
      eq: (col: string, val: unknown) => {
        if (col === "hotel_id") hotelIdsSeen.push(String(val));
        preds.push((r) => matchEq(r, col, val));
        return api;
      },
      in: (col: string, arr: unknown[]) => {
        preds.push((r) => arr.includes(r[col]));
        return api;
      },
      lt: (col: string, val: any) => (preds.push((r) => r[col] < val), api),
      gt: (col: string, val: any) => (preds.push((r) => r[col] > val), api),
      gte: (col: string, val: any) => (preds.push((r) => r[col] >= val), api),
      limit: (n: number) => ((limit = n), api),
      maybeSingle: () => Promise.resolve({ data: applied()[0] ?? null, error: null }),
      single: () => {
        const data = applied()[0] ?? null;
        return Promise.resolve({ data, error: data ? null : { message: "no rows" } });
      },
      then: (resolve: (v: any) => void) => resolve({ data: applied(), error: null }),
    };
    return api;
  }
  return { from: (t: string) => builder(t), hotelIdsSeen };
}

// ── 1) The form never carries a hotel id; a smuggled one is dropped by Zod.
test("public booking schema has no hotel_id and drops a smuggled one", () => {
  assert.equal("hotel_id" in publicBookingSchema.shape, false);
  const parsed = publicBookingSchema.parse({
    hotel_id: "22222222-2222-2222-2222-222222222222", // attacker-supplied tenant id
    slug: "hotel-a",
    room_type_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    rate_plan_id: "bbbbbbbb-bbbb-4bbb-9bbb-bbbbbbbbbbbb",
    check_in: "2026-08-10",
    check_out: "2026-08-13",
    adults: "2",
    first_name: "Ada",
    last_name: "Lovelace",
    email: "ada@example.com",
    phone: "+90 555 111 22 33",
  });
  assert.equal((parsed as Record<string, unknown>).hotel_id, undefined);
  assert.equal(parsed.slug, "hotel-a");
});

// ── 2) The rendered form only sends the slug, not a hotel id.
test("the booking form markup sends slug, never hotel_id", () => {
  const page = readFileSync(fileURLToPath(new URL("../app/book/[slug]/page.tsx", import.meta.url)), "utf8");
  assert.equal(/name="hotel_id"/.test(page), false);
  assert.match(page, /name="slug"/);
});

// ── 3) The hotel is resolved only from the slug (uuid or subdomain).
const HOTEL_A = {
  id: "11111111-1111-1111-1111-111111111111",
  name: "Hotel A",
  currency: "EUR",
  timezone: "Europe/Istanbul",
  contact_email: "a@example.com",
  settings: { hotelDefinition: { profile: { subdomain: "hotel-a" } } },
};
const HOTEL_B = {
  id: "22222222-2222-2222-2222-222222222222",
  name: "Hotel B",
  currency: "EUR",
  timezone: "Europe/Istanbul",
  contact_email: "b@example.com",
  settings: { hotelDefinition: { profile: { subdomain: "hotel-b" } } },
};

test("resolveBookingHotel resolves by subdomain and by uuid, null otherwise", async () => {
  const db = makeDb({ hotels: [HOTEL_A, HOTEL_B] });
  assert.equal((await resolveBookingHotel(db, "hotel-a"))?.id, HOTEL_A.id);
  assert.equal((await resolveBookingHotel(db, HOTEL_B.id))?.id, HOTEL_B.id);
  assert.equal(await resolveBookingHotel(db, "does-not-exist"), null);
});

test("resolveBookingHotel REJECTS an ambiguous duplicate subdomain (never picks the first)", async () => {
  const dupA = { ...HOTEL_A, id: "aaaaaaaa-0000-0000-0000-000000000001", settings: { hotelDefinition: { profile: { subdomain: "dup" } } } };
  const dupB = { ...HOTEL_B, id: "bbbbbbbb-0000-0000-0000-000000000002", settings: { hotelDefinition: { profile: { subdomain: "dup" } } } };
  const db = makeDb({ hotels: [dupA, dupB] });
  assert.equal(await resolveBookingHotel(db, "dup"), null); // ambiguous → refuse
  // A unique subdomain still resolves normally.
  const db2 = makeDb({ hotels: [dupA, { ...HOTEL_B, settings: { hotelDefinition: { profile: { subdomain: "unique-b" } } } }] });
  assert.equal((await resolveBookingHotel(db2, "unique-b"))?.id, HOTEL_B.id);
});

// ── 4) A room type / rate plan from Hotel B cannot be sold under Hotel A's slug,
//       because search is scoped to Hotel A and never reads Hotel B's tables.
test("searchBookingOptions is tenant-scoped: Hotel B inventory is unreachable via Hotel A", async () => {
  const db = makeDb({
    room_types: [
      { id: "rtA", hotel_id: HOTEL_A.id, name: "Deluxe A", code: "A", active: true, standard_occupancy: 2, max_adults: 3, max_children: 2, max_total: 4, max_infants: 1, allows_extra_bed: true, extra_bed_price_cents: 4500 },
      { id: "rtB", hotel_id: HOTEL_B.id, name: "Deluxe B", code: "B", active: true, standard_occupancy: 2, max_adults: 3, max_children: 2, max_total: 4, max_infants: 1, allows_extra_bed: true, extra_bed_price_cents: 4500 },
    ],
    room_categories: [
      { id: "catA", hotel_id: HOTEL_A.id, room_type_id: "rtA" },
      { id: "catB", hotel_id: HOTEL_B.id, room_type_id: "rtB" },
    ],
    rooms: [
      { id: "roomA", hotel_id: HOTEL_A.id, category_id: "catA", housekeeping_status: "clean" },
      { id: "roomB", hotel_id: HOTEL_B.id, category_id: "catB", housekeeping_status: "clean" },
    ],
    reservations: [],
    rate_plans: [
      { id: "rpA", hotel_id: HOTEL_A.id, name: "BAR", code: "BAR", active: true, agency_id: null, board_type_id: null, rate_type_id: null, meal_plan: "BB", pricing_model: "PER_ROOM", is_refundable: true },
      { id: "rpB", hotel_id: HOTEL_B.id, name: "BAR", code: "BAR", active: true, agency_id: null, board_type_id: null, rate_type_id: null, meal_plan: "BB", pricing_model: "PER_ROOM", is_refundable: true },
    ],
    rate_calendar: ["2026-08-10", "2026-08-11", "2026-08-12"].flatMap((date) => [
      { id: `ca-${date}`, hotel_id: HOTEL_A.id, room_type_id: "rtA", rate_plan_id: "rpA", date, base_price_cents: 16000, currency: "EUR", min_stay: 1, max_stay: null, closed_to_arrival: false, closed_to_departure: false, stop_sell: false, priority: 10 },
      { id: `cb-${date}`, hotel_id: HOTEL_B.id, room_type_id: "rtB", rate_plan_id: "rpB", date, base_price_cents: 16000, currency: "EUR", min_stay: 1, max_stay: null, closed_to_arrival: false, closed_to_departure: false, stop_sell: false, priority: 10 },
    ]),
    age_bands: [],
    child_pricing_rules: [],
    promotion_rules: [],
    tax_rules: [],
    board_types: [],
  });

  const online = readOnlineBookingSettings(HOTEL_A.settings);
  const options = await searchBookingOptions(db, { id: HOTEL_A.id, currency: "EUR" }, online, {
    checkIn: "2026-08-10",
    checkOut: "2026-08-13",
    adults: 2,
    childAges: [],
  });

  // Only Hotel A's option is offered; Hotel B's room type / plan never appear.
  assert.ok(options.length >= 1);
  assert.ok(options.every((o) => o.roomTypeId === "rtA" && o.ratePlanId === "rpA"));
  assert.equal(options.some((o) => o.roomTypeId === "rtB" || o.ratePlanId === "rpB"), false);
  // Every database read was scoped to Hotel A.
  assert.ok(db.hotelIdsSeen.length > 0);
  assert.ok(db.hotelIdsSeen.every((id) => id === HOTEL_A.id));
});
