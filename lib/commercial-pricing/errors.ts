// Typed, translated errors for the commercial pricing core.
//
// These NEVER carry raw Postgres/PostgREST text, SQL signatures or stack traces
// to a normal user. Server code throws `CommercialPricingError(code, detail)`;
// the calling action resolves a TR/DE/EN message with
// `commercialPricingMessage(code, lang, detail)` and shows only that. The full
// detail (e.g. which child ages are missing, which restriction codes fired)
// stays structured so the UI can render an actionable hint, never a SQL dump.

import type { AppLanguage } from "@/lib/i18n";

export type CommercialPricingErrorCode =
  | "child_ages_required"
  | "child_age_invalid"
  | "child_band_missing"
  | "child_count_mismatch"
  | "rate_plan_required"
  | "room_type_required"
  | "rate_setup_missing"
  | "quote_unavailable"
  | "data_source_error"
  | "pricing_conflict"
  | "explicit_contract_invalid"
  | "explicit_rate_plan_invalid"
  | "occupancy_rate_missing"
  | "child_rate_missing"
  | "no_price"
  | "invalid_night_payload"
  | "currency_invalid";

export type CommercialPricingErrorDetail = {
  /** How many children still have no determinable age. */
  missingChildAges?: number;
  /** Rate-engine restriction codes (STOP_SELL, NO_RATE, MIN_STAY…). */
  restrictions?: string[];
  /** Which data source failed to load (never the raw DB message). */
  source?: string;
  /** Free-form structured reason for payload / conflict errors. */
  reason?: string;
};

export class CommercialPricingError extends Error {
  readonly code: CommercialPricingErrorCode;
  readonly detail: CommercialPricingErrorDetail;
  constructor(code: CommercialPricingErrorCode, detail: CommercialPricingErrorDetail = {}) {
    super(code);
    this.name = "CommercialPricingError";
    this.code = code;
    this.detail = detail;
  }
}

export function isCommercialPricingError(value: unknown): value is CommercialPricingError {
  return value instanceof CommercialPricingError;
}

type Builder = (d: CommercialPricingErrorDetail, lang: AppLanguage) => string;

const list = (d: CommercialPricingErrorDetail) => (d.restrictions ?? []).join(", ");

// Every code has a message in all three supported languages. Keep them
// actionable — say what the operator must do next.
const MESSAGES: Record<CommercialPricingErrorCode, Record<AppLanguage, Builder>> = {
  child_ages_required: {
    tr: (d) => `Otomatik fiyat için ${d.missingChildAges ?? 0} çocuğun yaşı eksik. Devam etmeden önce çocuk yaşlarını girin.`,
    de: (d) => `Für die automatische Preisberechnung fehlt bei ${d.missingChildAges ?? 0} Kind(ern) das Alter. Bitte die Kinderalter erfassen.`,
    en: (d) => `Automatic pricing needs the age of ${d.missingChildAges ?? 0} child(ren). Enter the child ages before continuing.`,
  },
  child_age_invalid: {
    tr: () => "Girilen çocuk yaşı geçersiz. Yaşı 0 veya daha büyük bir tam sayı olarak girin.",
    de: () => "Ungültiges Kinderalter. Bitte eine ganze Zahl ab 0 eingeben.",
    en: () => "Invalid child age. Enter a whole number of 0 or more.",
  },
  child_count_mismatch: {
    tr: () => "Odaya girilen çocuk sayısı ile misafir kayıtlarındaki çocuk sayısı uyuşmuyor. Lütfen düzeltin.",
    de: () => "Die erfasste Kinderanzahl stimmt nicht mit den Gästedatensätzen überein. Bitte korrigieren.",
    en: () => "The child count does not match the occupant records. Please correct the occupancy data.",
  },
  child_band_missing: {
    tr: () => "Bir çocuğun yaşı tanımlı yaş gruplarından hiçbirine uymuyor. Lütfen yaş gruplarını yapılandırın.",
    de: () => "Das Alter eines Kindes passt in keine konfigurierte Altersgruppe. Bitte Altersgruppen einrichten.",
    en: () => "A child's age is not covered by any configured age band. Please configure the age bands.",
  },
  rate_plan_required: {
    tr: () => "Otomatik fiyat için bir fiyat kodu seçilmelidir.",
    de: () => "Für die automatische Preisberechnung muss ein Preiscode gewählt werden.",
    en: () => "A price code is required for automatic pricing.",
  },
  room_type_required: {
    tr: () => "Otomatik fiyat için oda tipi gereklidir.",
    de: () => "Für die automatische Preisberechnung ist ein Zimmertyp erforderlich.",
    en: () => "A room type is required for automatic pricing.",
  },
  rate_setup_missing: {
    tr: () => "Otomatik fiyat için gerekli fiyat tanımları bulunamadı.",
    de: () => "Die für die automatische Preisberechnung nötige Preiskonfiguration wurde nicht gefunden.",
    en: () => "The rate configuration required for automatic pricing was not found.",
  },
  quote_unavailable: {
    tr: (d) => `Otomatik fiyat hesaplanamadı: ${list(d)}.`,
    de: (d) => `Automatischer Preis nicht verfügbar: ${list(d)}.`,
    en: (d) => `Automatic pricing is unavailable: ${list(d)}.`,
  },
  data_source_error: {
    tr: () => "Fiyat verileri yüklenemedi. Lütfen tekrar deneyin veya yöneticinize başvurun.",
    de: () => "Preisdaten konnten nicht geladen werden. Bitte erneut versuchen oder den Administrator kontaktieren.",
    en: () => "Pricing data could not be loaded. Please try again or contact your administrator.",
  },
  pricing_conflict: {
    tr: () => "Aynı önceliğe sahip birden fazla sözleşme/fiyat/kural bulundu. Lütfen birini açıkça seçin.",
    de: () => "Mehrere Verträge/Preise/Regeln mit gleicher Priorität gefunden. Bitte eine ausdrücklich wählen.",
    en: () => "More than one contract/price/rule matched at equal priority. Please pick one explicitly.",
  },
  explicit_contract_invalid: {
    tr: () => "Seçilen sözleşme geçersiz, pasif veya bu rezervasyon için uygun değil. Fiyatlandırma durduruldu.",
    de: () => "Der gewählte Vertrag ist ungültig, inaktiv oder für diese Reservierung nicht anwendbar. Preisberechnung gestoppt.",
    en: () => "The selected contract is invalid, inactive or not applicable to this reservation. Pricing stopped.",
  },
  explicit_rate_plan_invalid: {
    tr: () => "Seçilen fiyat kodu geçersiz veya bu rezervasyon için uygun değil. Fiyatlandırma durduruldu.",
    de: () => "Der gewählte Preiscode ist ungültig oder für diese Reservierung nicht anwendbar. Preisberechnung gestoppt.",
    en: () => "The selected price code is invalid or not applicable to this reservation. Pricing stopped.",
  },
  occupancy_rate_missing: {
    tr: () => "Bu doluluk senaryosu için sözleşme fiyatı tanımlı değil. Lütfen fiyatı yapılandırın.",
    de: () => "Für diese Belegung ist kein Vertragspreis konfiguriert. Bitte den Preis hinterlegen.",
    en: () => "No contract price is configured for this occupancy. Please configure the rate.",
  },
  child_rate_missing: {
    tr: () => "Bu çocuk için geçerli bir fiyat kuralı yok. Çocuk otomatik olarak ücretsiz sayılmaz.",
    de: () => "Für dieses Kind gibt es keine gültige Preisregel. Ein Kind wird nicht automatisch kostenlos.",
    en: () => "No applicable price rule for this child. A child is never silently free.",
  },
  no_price: {
    tr: () => "Bu rezervasyon için geçerli bir ticari fiyat bulunamadı.",
    de: () => "Für diese Reservierung wurde kein gültiger kommerzieller Preis gefunden.",
    en: () => "No valid commercial price was found for this reservation.",
  },
  invalid_night_payload: {
    tr: (d) => `Gecelik fiyat verisi geçersiz${d.reason ? ` (${d.reason})` : ""}.`,
    de: (d) => `Ungültige Nächte-Preisdaten${d.reason ? ` (${d.reason})` : ""}.`,
    en: (d) => `Invalid nightly pricing payload${d.reason ? ` (${d.reason})` : ""}.`,
  },
  currency_invalid: {
    tr: () => "Geçersiz para birimi.",
    de: () => "Ungültige Währung.",
    en: () => "Invalid currency.",
  },
};

export function commercialPricingMessage(
  code: CommercialPricingErrorCode,
  lang: AppLanguage,
  detail: CommercialPricingErrorDetail = {},
): string {
  const byLang = MESSAGES[code];
  const builder = byLang?.[lang] ?? byLang?.en;
  return builder ? builder(detail, lang) : "İşlem tamamlanamadı.";
}

/** Resolve any thrown value to a safe TR/DE/EN message; never echoes raw SQL. */
export function safeCommercialMessage(error: unknown, lang: AppLanguage): string {
  if (isCommercialPricingError(error)) return commercialPricingMessage(error.code, lang, error.detail);
  return commercialPricingMessage("data_source_error", lang);
}
