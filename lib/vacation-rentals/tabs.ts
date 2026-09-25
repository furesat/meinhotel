import type { AppLanguage } from "@/lib/i18n";

const LABELS = {
  tr: { portfolio: "Portföy", cleaning: "Temizlik" },
  de: { portfolio: "Portfolio", cleaning: "Reinigung" },
  en: { portfolio: "Portfolio", cleaning: "Cleaning" },
} as const;

/** Section tabs of /apartments. */
export function vacationRentalTabs(language: AppLanguage) {
  const l = language === "tr" ? LABELS.tr : language === "en" ? LABELS.en : LABELS.de;
  return [
    { href: "/apartments", label: l.portfolio },
    { href: "/apartments/cleaning", label: l.cleaning },
  ];
}
