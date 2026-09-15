// Guest-facing wording for machine-readable outcomes.
//
// The booking rules (lib/booking/settings.ts) and the booking actions return
// CODES, never sentences — this module renders a code in the visitor's language.
// One mapping, used by the booking engine UI and by anything else that needs to
// explain why a stay cannot be booked.

import type { BookingWindowIssue } from "@/lib/booking/settings";
import { formatText, type WebsiteDictionary } from "@/lib/website/i18n";

export type BookingActionError =
  | "invalid_input"
  | "not_found"
  | "unavailable"
  | "sold_out"
  | "rate_limited"
  | "payment_unsupported"
  | "error";

export function describeBookingIssue(issue: BookingWindowIssue, dict: WebsiteDictionary): string {
  const rules = dict.booking.rules;
  switch (issue.code) {
    case "disabled":
      return rules.disabled;
    case "invalid_range":
      return rules.invalidRange;
    case "past":
      return rules.past;
    case "adults_only":
      return rules.adultsOnly;
    case "max_adults":
      return formatText(rules.maxAdults, { count: issue.value });
    case "max_children":
      return formatText(rules.maxChildren, { count: issue.value });
    case "min_stay":
      return formatText(rules.minStay, { count: issue.value });
    case "bookable_after":
      return formatText(rules.bookableAfter, { date: issue.date });
    case "season_start":
      return formatText(rules.seasonStart, { date: issue.date });
    case "season_end":
      return formatText(rules.seasonEnd, { date: issue.date });
  }
}

export function describeBookingError(error: BookingActionError, dict: WebsiteDictionary): string {
  switch (error) {
    case "invalid_input":
      return dict.errors.invalidInput;
    case "not_found":
      return dict.errors.notFound;
    case "unavailable":
      return dict.errors.unavailable;
    case "sold_out":
      return dict.errors.soldOut;
    case "rate_limited":
      return dict.errors.rateLimited;
    case "payment_unsupported":
      return dict.errors.paymentUnsupported;
    case "error":
    default:
      return dict.errors.generic;
  }
}
