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
 * Validate a requested stay against the live online-booking settings.
 * Returns a Turkish guest-facing message, or null when bookable.
 */
export function bookingWindowIssue(
  s: OnlineBookingSettings,
  {
    checkIn,
    checkOut,
    adults,
    childCount,
    today,
  }: { checkIn: string; checkOut: string; adults: number; childCount: number; today: string },
): string | null {
  if (!s.enabled) return "Online rezervasyon şu anda kapalı.";
  if (checkOut <= checkIn) return "Çıkış tarihi girişten sonra olmalı.";
  if (checkIn < today) return "Geçmiş tarihe rezervasyon yapılamaz.";
  if (s.couplesOnly && childCount > 0) return "Bu tesis yalnızca yetişkin konuk kabul etmektedir.";
  if (s.maxAdults != null && s.maxAdults > 0 && adults > s.maxAdults) return `Oda başına en fazla ${s.maxAdults} yetişkin seçilebilir.`;
  if (s.maxChildren != null && s.maxChildren >= 0 && childCount > s.maxChildren) return `Oda başına en fazla ${s.maxChildren} çocuk seçilebilir.`;
  const nights = Math.round((Date.parse(`${checkOut}T00:00:00Z`) - Date.parse(`${checkIn}T00:00:00Z`)) / 86_400_000);
  if (s.minStay != null && s.minStay > 0 && nights < s.minStay) return `En az ${s.minStay} gece konaklama gereklidir.`;
  if (s.bookableAfterDays != null && s.bookableAfterDays > 0) {
    const earliest = new Date(Date.parse(`${today}T00:00:00Z`) + s.bookableAfterDays * 86_400_000).toISOString().slice(0, 10);
    if (checkIn < earliest) return `Online rezervasyon en erken ${earliest} tarihli girişler için yapılabilir.`;
  }
  if (s.seasonStart && checkIn < s.seasonStart) return `Rezervasyonlar ${s.seasonStart} tarihinden itibaren açıktır.`;
  if (s.seasonEnd && checkOut > s.seasonEnd) return `Rezervasyonlar en geç ${s.seasonEnd} tarihine kadar yapılabilir.`;
  return null;
}
