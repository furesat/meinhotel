export const DEFAULT_LOCALE = "de" as const;

export const SUPPORTED_LOCALES = ["de", "tr", "en"] as const;
export type SupportedLocale = (typeof SUPPORTED_LOCALES)[number];

export const LOCALE_LABELS: Record<SupportedLocale, string> = {
  de: "Deutsch",
  tr: "Türkçe",
  en: "English",
};

/**
 * Ordered rollout queue for production PMS localization.
 * A locale must not move into SUPPORTED_LOCALES until every required surface
 * below has complete, reviewed strings and the localization architecture test
 * is green.
 */
export const LOCALE_ROLLOUT_QUEUE = [
  "es",
  "fr",
  "it",
  "pt",
  "pl",
  "nl",
  "ru",
  "ar",
  "zh-CN",
  "ja",
  "ko",
  "ro",
  "cs",
  "hu",
  "el",
  "uk",
  "bg",
  "hr",
  "sr",
  "sk",
  "sl",
  "sv",
  "da",
  "no",
  "fi",
] as const;

export const LOCALIZATION_SURFACES = [
  "lib/i18n.ts",
  "lib/app-errors.ts",
  "lib/settings-i18n.ts",
  "lib/hotel-definition-i18n.ts",
  "lib/reports-i18n.ts",
  "lib/pos-i18n.ts",
  "lib/quick-posting-i18n.ts",
  "lib/pos/bar-i18n.ts",
  "lib/windows/i18n.ts",
  "lib/front-office/desk-i18n.ts",
  "lib/reference-management/i18n.ts",
  "lib/pos/atomic-basket.ts",
  "lib/pos/atomic-product-items.ts",
  "lib/payments/transactions.ts",
  "lib/commercial-pricing/errors.ts",
  "lib/reservation-pricing/posting-messages.ts",
  // Guest-facing surface: the public hotel websites + direct booking engine.
  "lib/website/i18n.ts",
  // Staff-facing surface: the website CMS inside PMS settings.
  "lib/website-settings-i18n.ts",
] as const;

export const localeToIntlTag = (locale: SupportedLocale): string => {
  switch (locale) {
    case "de":
      return "de-AT";
    case "tr":
      return "tr-TR";
    case "en":
      return "en-GB";
  }
};
