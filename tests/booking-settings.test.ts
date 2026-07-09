import test from "node:test";
import assert from "node:assert/strict";
import {
  readOnlineBookingSettings,
  readBookingBrand,
  bookingWindowIssue,
} from "../lib/booking/settings";

function settingsWith(online: Record<string, unknown>) {
  return { hotelDefinition: { online } };
}

test("readOnlineBookingSettings maps the online group", () => {
  const s = readOnlineBookingSettings(
    settingsWith({
      hideOnPortal: false,
      maxAdults: 3,
      maxChildren: 2,
      couplesOnly: true,
      askBirthDate: true,
      minStay: 2,
      bookableAfterDays: 1,
      seasonStart: "2026-05-01",
      seasonEnd: "2026-10-31",
      maxVisibleRooms: 5,
      whatsapp: "+90 555 111 22 33",
    }),
  );
  assert.equal(s.enabled, true);
  assert.equal(s.maxAdults, 3);
  assert.equal(s.couplesOnly, true);
  assert.equal(s.minStay, 2);
  assert.equal(s.seasonStart, "2026-05-01");
  assert.equal(s.maxVisibleRooms, 5);
  assert.equal(s.whatsapp, "+90 555 111 22 33");
});

test("hideOnPortal switches booking off; missing settings default to enabled", () => {
  assert.equal(readOnlineBookingSettings(settingsWith({ hideOnPortal: true })).enabled, false);
  assert.equal(readOnlineBookingSettings(undefined).enabled, true);
});

test("readBookingBrand prefers theme logo and reads profile description", () => {
  const brand = readBookingBrand({
    hotelDefinition: {
      profile: { logoUrl: "profile.png", description: "Deniz kenarında.", subdomain: "dorana" },
      theme: { logoUrl: "theme.png", primaryColor: "#9352f4" },
    },
  });
  assert.equal(brand.logoUrl, "theme.png");
  assert.equal(brand.description, "Deniz kenarında.");
  assert.equal(brand.primaryColor, "#9352f4");
  assert.equal(brand.subdomain, "dorana");
});

const base = readOnlineBookingSettings(settingsWith({}));
const stay = { checkIn: "2026-08-10", checkOut: "2026-08-12", adults: 2, childCount: 0, today: "2026-07-01" };

test("bookingWindowIssue passes a plain valid stay", () => {
  assert.equal(bookingWindowIssue(base, stay), null);
});

test("bookingWindowIssue enforces the live settings", () => {
  assert.ok(bookingWindowIssue({ ...base, enabled: false }, stay));
  assert.ok(bookingWindowIssue(base, { ...stay, checkOut: "2026-08-10" }));
  assert.ok(bookingWindowIssue(base, { ...stay, checkIn: "2026-06-01", checkOut: "2026-06-03" }));
  assert.ok(bookingWindowIssue({ ...base, couplesOnly: true }, { ...stay, childCount: 1 }));
  assert.ok(bookingWindowIssue({ ...base, maxAdults: 2 }, { ...stay, adults: 3 }));
  assert.ok(bookingWindowIssue({ ...base, minStay: 3 }, stay));
  assert.ok(bookingWindowIssue({ ...base, bookableAfterDays: 60 }, stay));
  assert.ok(bookingWindowIssue({ ...base, seasonStart: "2026-09-01" }, stay));
  assert.ok(bookingWindowIssue({ ...base, seasonEnd: "2026-08-11" }, stay));
});
