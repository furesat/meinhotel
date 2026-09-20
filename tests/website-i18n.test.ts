import test from "node:test";
import assert from "node:assert/strict";
import { formatText, getWebsiteDictionary } from "../lib/website/i18n";
import { localizeHotelTerm } from "../lib/website/marketing-terms";
import { WEBSITE_LOCALES } from "../lib/website/locale";
import { describeBookingError, describeBookingIssue, type BookingActionError } from "../lib/website/messages";
import type { BookingWindowIssue } from "../lib/booking/settings";
import { bookingWindowIssue, bookingWindowIssueDetail, readOnlineBookingSettings } from "../lib/booking/settings";

function keyPaths(value: unknown, prefix = ""): string[] {
  if (!value || typeof value !== "object") return [prefix];
  return Object.entries(value as Record<string, unknown>).flatMap(([key, child]) =>
    keyPaths(child, prefix ? `${prefix}.${key}` : key),
  );
}

test("every locale ships the same dictionary keys with non-empty values", () => {
  const reference = keyPaths(getWebsiteDictionary("de")).sort();
  for (const locale of WEBSITE_LOCALES) {
    const dict = getWebsiteDictionary(locale);
    assert.deepEqual(keyPaths(dict).sort(), reference, `${locale} dictionary shape differs`);
    for (const path of reference) {
      const value = path.split(".").reduce<unknown>((node, key) => (node as Record<string, unknown>)?.[key], dict);
      assert.equal(typeof value, "string", `${locale}.${path} must be a string (client components cannot receive functions)`);
      assert.ok(String(value).trim().length > 0, `${locale}.${path} is empty`);
    }
  }
});

test("placeholders resolve and unknown ones are left untouched", () => {
  assert.equal(formatText("Step {{current}} of {{total}}", { current: 2, total: 5 }), "Step 2 of 5");
  assert.equal(formatText("{{missing}}"), "{{missing}}");
});

const ISSUES: BookingWindowIssue[] = [
  { code: "disabled" },
  { code: "invalid_range" },
  { code: "past" },
  { code: "adults_only" },
  { code: "max_adults", value: 3 },
  { code: "max_children", value: 2 },
  { code: "min_stay", value: 4 },
  { code: "bookable_after", date: "2026-10-01" },
  { code: "season_start", date: "2026-05-01" },
  { code: "season_end", date: "2026-10-31" },
];

const ERRORS: BookingActionError[] = [
  "invalid_input",
  "not_found",
  "unavailable",
  "sold_out",
  "rate_limited",
  "payment_unsupported",
  "error",
];

test("every booking rule and error is explained in every language, with its numbers filled in", () => {
  for (const locale of WEBSITE_LOCALES) {
    const dict = getWebsiteDictionary(locale);
    for (const issue of ISSUES) {
      const message = describeBookingIssue(issue, dict);
      assert.ok(message.trim().length > 0, `${locale}: ${issue.code} unexplained`);
      assert.equal(/\{\{\w+\}\}/.test(message), false, `${locale}: ${issue.code} left a placeholder`);
      if ("value" in issue) assert.match(message, new RegExp(String(issue.value)));
      if ("date" in issue) assert.match(message, new RegExp(issue.date));
    }
    for (const error of ERRORS) {
      assert.ok(describeBookingError(error, dict).trim().length > 0, `${locale}: ${error} unexplained`);
    }
  }
});

test("the booking rules themselves are language-free and shared with the PMS booking page", () => {
  const settings = readOnlineBookingSettings({
    hotelDefinition: { online: { maxAdults: 2, minStay: 3, couplesOnly: true, seasonStart: "2026-05-01" } },
  });
  const request = { checkIn: "2026-06-01", checkOut: "2026-06-02", adults: 4, childCount: 0, today: "2026-01-01" };
  assert.deepEqual(bookingWindowIssueDetail(settings, request), { code: "max_adults", value: 2 });
  // The Turkish PMS wording is derived from the SAME rule evaluation.
  assert.match(bookingWindowIssue(settings, request) ?? "", /2 yetişkin/);
  assert.equal(bookingWindowIssueDetail(settings, { ...request, adults: 2, checkOut: "2026-06-05" }), null);
  assert.deepEqual(bookingWindowIssueDetail(settings, { ...request, adults: 2, childCount: 1, checkOut: "2026-06-05" }), {
    code: "adults_only",
  });
});

test("legacy PMS labels are translated for English while unknown hotel names remain untouched", () => {
  assert.equal(localizeHotelTerm("Alpin Frühbucher", "en"), "Alpine Early Booking");
  assert.equal(localizeHotelTerm("Halbpension", "en"), "Half board");
  assert.equal(localizeHotelTerm("Frühstück", "en"), "Breakfast included");
  assert.equal(localizeHotelTerm("Alpin Frühbucher", "de"), "Alpin Frühbucher");
  assert.equal(localizeHotelTerm("Custom Partner Rate", "en"), "Custom Partner Rate");
});
