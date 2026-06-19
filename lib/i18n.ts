import { cookies } from "next/headers";

export const languages = ["de", "tr", "en"] as const;
export type AppLanguage = (typeof languages)[number];
export const languageCookie = "meinhotel_lang";

const dictionaries = {
  de: { dashboard: "Dashboard", reservations: "Reservierungen", calendar: "Kalender", roomRack: "Room Rack", rooms: "Zimmer", guests: "Gäste", housekeeping: "Housekeeping", settings: "Einstellungen", logout: "Abmelden", language: "Sprache", noHotelYet: "Noch kein Hotel", loggedInAs: "Angemeldet als" },
  tr: { dashboard: "Panel", reservations: "Rezervasyonlar", calendar: "Takvim", roomRack: "Oda Rack", rooms: "Odalar", guests: "Misafirler", housekeeping: "Kat Hizmetleri", settings: "Ayarlar", logout: "Çıkış", language: "Dil", noHotelYet: "Henüz otel yok", loggedInAs: "Giriş yapan" },
  en: { dashboard: "Dashboard", reservations: "Reservations", calendar: "Calendar", roomRack: "Room Rack", rooms: "Rooms", guests: "Guests", housekeeping: "Housekeeping", settings: "Settings", logout: "Logout", language: "Language", noHotelYet: "No hotel yet", loggedInAs: "Logged in as" },
} satisfies Record<AppLanguage, Record<string, string>>;

export async function getAppLanguage(): Promise<AppLanguage> {
  const store = await cookies();
  const value = store.get(languageCookie)?.value;
  return languages.includes(value as AppLanguage) ? value as AppLanguage : "de";
}

export function getDictionary(language: AppLanguage) {
  return dictionaries[language];
}
