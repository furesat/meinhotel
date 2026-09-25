import type { AppLanguage } from "@/lib/i18n";

const LABELS = {
  tr: { portfolio: "Portföy", cleaning: "Temizlik", checkin: "Self check-in", owners: "Ev sahibi" },
  de: { portfolio: "Portfolio", cleaning: "Reinigung", checkin: "Self-Check-in", owners: "Eigentümer" },
  en: { portfolio: "Portfolio", cleaning: "Cleaning", checkin: "Self check-in", owners: "Owners" },
} as const;

/** Section tabs of /apartments. */
export function vacationRentalTabs(language: AppLanguage) {
  const l = language === "tr" ? LABELS.tr : language === "en" ? LABELS.en : LABELS.de;
  return [
    { href: "/apartments", label: l.portfolio },
    { href: "/apartments/cleaning", label: l.cleaning },
    { href: "/apartments/checkin", label: l.checkin },
    { href: "/apartments/owners", label: l.owners },
  ];
}
