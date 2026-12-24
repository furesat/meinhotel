import type { AppLanguage } from "@/lib/i18n";

// A saved reservation without a price bills nothing: the balance shows 0 and
// the day-end refuses to close. The desk has to hear that when it saves.
const NOTICE: Record<AppLanguage, { unpriced: string; changed: string }> = {
  de: {
    unpriced: "Reservierung gespeichert, aber noch ohne Preis. Bitte im Reiter „Preise“ eintragen.",
    changed: "Reservierung gespeichert. Der Preis passt nicht mehr zum Zeitraum. Bitte im Reiter „Preise“ prüfen.",
  },
  en: {
    unpriced: "Reservation saved, but it has no price yet. Please add one in the “Prices” tab.",
    changed: "Reservation saved. The price no longer matches the stay. Please check it in the “Prices” tab.",
  },
  tr: {
    unpriced: "Rezervasyon kaydedildi, ancak henüz fiyatı yok. Lütfen “Fiyatlar” sekmesinden girin.",
    changed: "Rezervasyon kaydedildi. Fiyat artık konaklama tarihleriyle uyuşmuyor. Lütfen “Fiyatlar” sekmesinden kontrol edin.",
  },
};

export type StayPriceState = "priced" | "unpriced" | "changed";

export function stayPriceNotice(state: StayPriceState, language: AppLanguage, reason?: string): string | null {
  if (state === "priced") return null;
  return reason ? `${NOTICE[language][state]} (${reason})` : NOTICE[language][state];
}

/** True when the stored nights are exactly the nights of the stay. */
export function pricingCoversStay(stayDates: readonly string[], checkIn: string, checkOut: string): boolean {
  const have = new Set(stayDates);
  let count = 0;
  for (let day = checkIn; day < checkOut; count += 1) {
    if (!have.has(day)) return false;
    const next = new Date(`${day}T00:00:00Z`);
    next.setUTCDate(next.getUTCDate() + 1);
    day = next.toISOString().slice(0, 10);
  }
  return count === have.size;
}
