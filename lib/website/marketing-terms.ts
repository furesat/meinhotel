// Guest-facing labels sourced from legacy PMS columns are plain strings, not
// translated JSONB. Translate only the explicitly known hotel/demo terms;
// unknown operator-defined names pass through unchanged.
import type { WebsiteLocale } from "@/lib/website/locale";

const TERMS: Record<string, { en: string; tr: string }> = {
  "Doppelbett 180 × 200": { en: "Double bed 180 × 200", tr: "Çift kişilik yatak 180 × 200" },
  "Doppelbett + Schlafsofa": { en: "Double bed + sofa bed", tr: "Çift kişilik yatak + çekyat" },
  "Kingsize 200 × 200": { en: "King-size bed 200 × 200", tr: "King-size yatak 200 × 200" },
  "Kingsize + Schlafcouch": { en: "King-size bed + sofa bed", tr: "King-size yatak + çekyat" },
  "Zwei Schlafzimmer, Kingsize": { en: "Two bedrooms, king-size beds", tr: "İki yatak odası, king-size yataklar" },
  "Alpin Doppelzimmer": { en: "Alpine Double Room", tr: "Alpin Çift Kişilik Oda" },
  "Alpin Komfortzimmer": { en: "Alpine Comfort Room", tr: "Alpin Konfor Oda" },
  "Junior Suite Alpenblick": { en: "Junior Suite with Alpine View", tr: "Alp Manzaralı Junior Süit" },
  "Alpin Flexibel": { en: "Alpine Flexible Rate", tr: "Alpin Esnek Fiyat" },
  "Alpin Frühbucher": { en: "Alpine Early Booking", tr: "Alpin Erken Rezervasyon" },
  "Alpin Spa-Paket": { en: "Alpine Spa Package", tr: "Alpin Spa Paketi" },
  "Familienzeit": { en: "Family Time", tr: "Aile Zamanı" },
  "Business & Berge": { en: "Business & Mountains", tr: "İş & Dağlar" },
  "Frühstück": { en: "Breakfast included", tr: "Kahvaltı dahil" },
  "Halbpension": { en: "Half board", tr: "Yarım pansiyon" },
  "Vollpension": { en: "Full board", tr: "Tam pansiyon" },
  "Nur Übernachtung": { en: "Room only", tr: "Yalnızca konaklama" },
};

export function localizeHotelTerm(value: string | null | undefined, locale: WebsiteLocale): string {
  if (!value) return "";
  if (locale === "de") return value;
  return TERMS[value.trim()]?.[locale] ?? value;
}
