import test from "node:test";
import assert from "node:assert/strict";
import { buildIcalFeed, parseIcalBusyRanges } from "../lib/vacation-rentals/ical";
import { isPrivateAddress, validateFeedUrl } from "../lib/vacation-rentals/feed-url";
import { doubleBookings, occupiedNights, planIcalSync, unitStatus, viennaCap, type Occupancy } from "../lib/vacation-rentals/portfolio";

const AIRBNB = [
  "BEGIN:VCALENDAR",
  "PRODID:-//Airbnb Inc//Hosting Calendar 0.8.8//EN",
  "BEGIN:VEVENT",
  "DTEND;VALUE=DATE:20261005",
  "DTSTART;VALUE=DATE:20261001",
  "UID:1418fb94e984-abc@airbnb.com",
  "DESCRIPTION:Reservation URL: https://www.airbnb.com/hosting/reservations/details/HMABC\\nPhone",
  "  Number (Last 4 Digits): 1234",
  "SUMMARY:Reserved",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "DTSTART:20261010T150000Z",
  "DTEND:20261012T100000Z",
  "UID:booking-2",
  "SUMMARY:CLOSED - Not available",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "DTSTART;VALUE=DATE:20261020",
  "UID:one-night",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "DTSTART;VALUE=DATE:20261101",
  "DTEND;VALUE=DATE:20261103",
  "STATUS:CANCELLED",
  "UID:gone",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "DTSTART;VALUE=DATE:20261201",
  "DTEND;VALUE=DATE:20261130",
  "UID:inverted",
  "END:VEVENT",
  "END:VCALENDAR",
].join("\r\n");

test("iCal import: channel events become busy night ranges", () => {
  const ranges = parseIcalBusyRanges(AIRBNB);
  assert.deepEqual(ranges.map((r) => [r.uid, r.start, r.end]), [
    ["1418fb94e984-abc@airbnb.com", "2026-10-01", "2026-10-05"],
    ["booking-2", "2026-10-10", "2026-10-12"],
    ["one-night", "2026-10-20", "2026-10-21"],
  ]);
  assert.equal(ranges[1].summary, "CLOSED - Not available");
  assert.deepEqual(parseIcalBusyRanges("garbage"), []);
});

test("iCal export: valid, folded, no guest data, round-trips through the parser", () => {
  const feed = buildIcalFeed({
    calendarName: "Top 3, Haus am See",
    ranges: [{ uid: "res-1", start: "2026-10-01", end: "2026-10-04" }, { uid: "bad", start: "2026-10-05", end: "2026-10-05" }],
    stampUtc: "2026-09-25T10:00:00.123Z",
  });
  assert.match(feed, /^BEGIN:VCALENDAR\r\n/);
  assert.match(feed, /X-WR-CALNAME:Top 3\\, Haus am See\r\n/);
  assert.match(feed, /DTSTAMP:20260925T100000Z/);
  assert.equal((feed.match(/BEGIN:VEVENT/g) ?? []).length, 1);
  for (const line of feed.split("\r\n")) assert.ok(Buffer.byteLength(line) <= 75, line);
  assert.deepEqual(parseIcalBusyRanges(feed).map((r) => [r.start, r.end]), [["2026-10-01", "2026-10-04"]]);
});

test("feed URLs: https to public hosts only (SSRF guard)", () => {
  assert.equal(validateFeedUrl("https://www.airbnb.com/calendar/ical/123.ics?s=abc").ok, true);
  const bad = ["http://www.airbnb.com/x.ics", "https://localhost/x", "https://127.0.0.1/x", "https://169.254.169.254/latest", "https://10.1.2.3/x",
    "https://user:pw@example.com/x", "https://example.com:8443/x", "https://db.internal/x", "ftp://example.com", "not a url", "https://intranet/x"];
  for (const u of bad) assert.equal(validateFeedUrl(u).ok, false, u);
  assert.equal(isPrivateAddress("192.168.1.5"), true);
  assert.equal(isPrivateAddress("172.20.0.1"), true);
  assert.equal(isPrivateAddress("172.32.0.1"), false);
  assert.equal(isPrivateAddress("100.100.0.1"), true);
  assert.equal(isPrivateAddress("::1"), true);
  assert.equal(isPrivateAddress("fd12::1"), true);
  assert.equal(isPrivateAddress("::ffff:127.0.0.1"), true);
  assert.equal(isPrivateAddress("8.8.8.8"), false);
  assert.equal(isPrivateAddress("2a00:1450::1"), false);
});

const occ = (id: string, start: string, end: string, source: Occupancy["source"] = "reservation", roomId = "r1"): Occupancy => ({ id, roomId, start, end, source, label: id });

test("occupied nights count overlaps once; Vienna 90-night rule", () => {
  const items = [occ("a", "2026-12-30", "2027-01-03"), occ("b", "2026-12-31", "2027-01-02", "channel")];
  assert.equal(occupiedNights(items, "2026-01-01", "2027-01-01"), 2);
  assert.equal(occupiedNights(items, "2027-01-01", "2028-01-01"), 2);
  const many = [occ("x", "2026-01-01", "2026-03-20")]; // 78 nights
  assert.deepEqual(viennaCap(many, 2026), { used: 78, limit: 90, remaining: 12, level: "warn" });
  assert.equal(viennaCap([occ("y", "2026-01-01", "2026-04-05")], 2026).level, "over");
  assert.equal(viennaCap([occ("z", "2026-05-01", "2026-05-08")], 2026).level, "ok");
});

test("double bookings: a channel booking overlapping anything, future only", () => {
  const items = [
    occ("res", "2026-10-01", "2026-10-05"),
    occ("air", "2026-10-04", "2026-10-06", "channel"),
    occ("old-air", "2026-01-01", "2026-01-05", "channel"),
    occ("old-res", "2026-01-03", "2026-01-04"),
    occ("other-room", "2026-10-01", "2026-10-05", "channel", "r2"),
  ];
  const found = doubleBookings(items, "2026-09-25");
  assert.equal(found.length, 1);
  assert.equal(found[0].firstNight, "2026-10-04");
  assert.deepEqual([found[0].a.id, found[0].b.id], ["res", "air"]);
});

test("unit status: current guest, next arrival, departure, 30-day occupancy", () => {
  const items = [occ("now", "2026-09-23", "2026-09-26"), occ("next", "2026-09-28", "2026-10-03", "channel")];
  const s = unitStatus(items, "2026-09-25");
  assert.equal(s.current?.id, "now");
  assert.equal(s.nextArrival?.id, "next");
  assert.equal(s.nextDeparture, "2026-09-26");
  assert.equal(Math.round(s.occupancy30 * 30), 6);
  assert.equal(unitStatus([], "2026-09-25").occupancy30, 0);
});

test("iCal sync plan: insert new, release cancelled, move changed, keep history", () => {
  const existing = [
    { id: "b1", external_uid: "keep", start_date: "2026-10-01", end_date: "2026-10-03" },
    { id: "b2", external_uid: "moved", start_date: "2026-10-10", end_date: "2026-10-12" },
    { id: "b3", external_uid: "cancelled", start_date: "2026-11-01", end_date: "2026-11-02" },
    { id: "b4", external_uid: "past", start_date: "2026-08-01", end_date: "2026-08-03" },
  ];
  const plan = planIcalSync(existing, [
    { uid: "keep", start: "2026-10-01", end: "2026-10-03", summary: "" },
    { uid: "moved", start: "2026-10-11", end: "2026-10-13", summary: "" },
    { uid: "new", start: "2026-12-01", end: "2026-12-05", summary: "" },
    { uid: "old-event", start: "2026-07-01", end: "2026-07-02", summary: "" },
  ], "2026-09-25");
  assert.deepEqual(plan.insert.map((e) => e.uid).sort(), ["moved", "new"]);
  assert.deepEqual(plan.release.sort(), ["b2", "b3"]);
});

test("the module is on by default; only an explicit switch-off hides it", async () => {
  const { vacationRentalsEnabled } = await import("../lib/vacation-rentals/i18n");
  assert.equal(vacationRentalsEnabled({}), true);
  assert.equal(vacationRentalsEnabled(null), true);
  assert.equal(vacationRentalsEnabled({ modules: { vacationRentals: true } }), true);
  assert.equal(vacationRentalsEnabled({ modules: { vacationRentals: false } }), false);
});
