// Live booking-engine configuration, read from the hotel's PMS settings on
// every request (Settings → Hotel Defaults → Online Reservation + Theme +
// Profile). Changing a setting in the PMS immediately changes the public
// booking page — no redeploy, no cache.

export type OnlineBookingSettings = {
  /** hideOnPortal=true switches the public page off entirely. */
  enabled: boolean;
  maxAdults: number | null;
  maxChildren: number | null;
  /** couplesOnly: adults-only property — stays with children are refused. */
  couplesOnly: boolean;
  askBirthDate: boolean;
  minStay: number | null;
  /** Earliest bookable arrival = today + bookableAfterDays. */
  bookableAfterDays: number | null;
  seasonStart: string | null;
  seasonEnd: string | null;
  maxVisibleRooms: number | null;
  defaultRoomTypeId: string | null;
  onlineAgencyId: string | null;
  whatsapp: string | null;
};

export type BookingBrand = {
  logoUrl: string | null;
  description: string | null;
  primaryColor: string | null;
  subdomain: string | null;
};

function asObject(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function str(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function int(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() && Number.isFinite(Number(value))) return Number(value);
  return null;
}

export function readOnlineBookingSettings(settings: unknown): OnlineBookingSettings {
  const online = asObject(asObject(asObject(settings).hotelDefinition).online);
  return {
    enabled: online.hideOnPortal !== true,
    maxAdults: int(online.maxAdults),
    maxChildren: int(online.maxChildren),
    couplesOnly: online.couplesOnly === true,
    askBirthDate: online.askBirthDate === true,
    minStay: int(online.minStay),
    bookableAfterDays: int(online.bookableAfterDays),
    seasonStart: str(online.seasonStart),
    seasonEnd: str(online.seasonEnd),
    maxVisibleRooms: int(online.maxVisibleRooms),
    defaultRoomTypeId: str(online.defaultRoomTypeId),
    onlineAgencyId: str(online.onlineAgencyId),
    whatsapp: str(online.whatsapp),
  };
}

export function readBookingBrand(settings: unknown): BookingBrand {
  const definition = asObject(asObject(settings).hotelDefinition);
  const profile = asObject(definition.profile);
  const theme = asObject(definition.theme);
  return {
    logoUrl: str(theme.logoUrl) ?? str(profile.logoUrl),
    description: str(profile.description),
    primaryColor: str(theme.primaryColor),
    subdomain: str(profile.subdomain),
  };
}

/**
 * A reason a requested stay cannot be booked online, as a CODE + parameters.
 *
 * The public booking engine and the hotel websites render these in the guest's
 * own language, so the rules themselves must not carry a language. There is
 * exactly one rule set (this function); `bookingWindowIssue` below is the
 * Turkish rendering of it, kept for the existing PMS-side booking page.
 */
export type BookingWindowIssue =
  | { code: "disabled" }
  | { code: "invalid_range" }
  | { code: "past" }
  | { code: "adults_only" }
  | { code: "max_adults"; value: number }
  | { code: "max_children"; value: number }
  | { code: "min_stay"; value: number }
  | { code: "bookable_after"; date: string }
  | { code: "season_start"; date: string }
  | { code: "season_end"; date: string };

export type BookingWindowRequest = {
  checkIn: string;
  checkOut: string;
  adults: number;
  childCount: number;
  today: string;
};

export function bookingWindowIssueDetail(
  s: OnlineBookingSettings,
  { checkIn, checkOut, adults, childCount, today }: BookingWindowRequest,
): BookingWindowIssue | null {
  if (!s.enabled) return { code: "disabled" };
  if (checkOut <= checkIn) return { code: "invalid_range" };
  if (checkIn < today) return { code: "past" };
  if (s.couplesOnly && childCount > 0) return { code: "adults_only" };
  if (s.maxAdults != null && s.maxAdults > 0 && adults > s.maxAdults) return { code: "max_adults", value: s.maxAdults };
  if (s.maxChildren != null && s.maxChildren >= 0 && childCount > s.maxChildren)
    return { code: "max_children", value: s.maxChildren };
  const nights = Math.round((Date.parse(`${checkOut}T00:00:00Z`) - Date.parse(`${checkIn}T00:00:00Z`)) / 86_400_000);
  if (s.minStay != null && s.minStay > 0 && nights < s.minStay) return { code: "min_stay", value: s.minStay };
  if (s.bookableAfterDays != null && s.bookableAfterDays > 0) {
    const earliest = new Date(Date.parse(`${today}T00:00:00Z`) + s.bookableAfterDays * 86_400_000)
      .toISOString()
      .slice(0, 10);
    if (checkIn < earliest) return { code: "bookable_after", date: earliest };
  }
  if (s.seasonStart && checkIn < s.seasonStart) return { code: "season_start", date: s.seasonStart };
  if (s.seasonEnd && checkOut > s.seasonEnd) return { code: "season_end", date: s.seasonEnd };
  return null;
}

/**
 * Validate a requested stay against the live online-booking settings.
 * Returns a Turkish guest-facing message, or null when bookable.
 */
export function bookingWindowIssue(s: OnlineBookingSettings, request: BookingWindowRequest): string | null {
  const issue = bookingWindowIssueDetail(s, request);
  if (!issue) return null;
  switch (issue.code) {
    case "disabled":
      return "Online rezervasyon şu anda kapalı.";
    case "invalid_range":
      return "Çıkış tarihi girişten sonra olmalı.";
    case "past":
      return "Geçmiş tarihe rezervasyon yapılamaz.";
    case "adults_only":
      return "Bu tesis yalnızca yetişkin konuk kabul etmektedir.";
    case "max_adults":
      return `Oda başına en fazla ${issue.value} yetişkin seçilebilir.`;
    case "max_children":
      return `Oda başına en fazla ${issue.value} çocuk seçilebilir.`;
    case "min_stay":
      return `En az ${issue.value} gece konaklama gereklidir.`;
    case "bookable_after":
      return `Online rezervasyon en erken ${issue.date} tarihli girişler için yapılabilir.`;
    case "season_start":
      return `Rezervasyonlar ${issue.date} tarihinden itibaren açıktır.`;
    case "season_end":
      return `Rezervasyonlar en geç ${issue.date} tarihine kadar yapılabilir.`;
  }
}
