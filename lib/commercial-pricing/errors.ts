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
  | "child_age_missing"
  | "child_age_invalid"
  | "child_band_missing"
  | "child_count_mismatch"
  | "rate_plan_required"
  | "room_type_required"
  | "rate_setup_missing"
  | "quote_unavailable"
  | "pricing_not_found"
  | "data_source_error"
  | "pricing_conflict"
  | "contract_invalid"
  | "explicit_contract_invalid"
  | "explicit_rate_plan_invalid"
  | "rate_period_missing"
  | "occupancy_rate_missing"
  | "child_rate_missing"
  | "currency_rate_missing"
  | "zero_price_approval_required"
  | "pricing_changed"
  | "pricing_update_conflict"
  | "pricing_posted_locked"
  | "pricing_commit_unavailable"
  | "manual_price_not_allowed"
  | "no_price"
  | "invalid_night_payload"
  | "currency_invalid";

export type CommercialPricingErrorDetail = {
  /** How many children still have no determinable age. */
  missingChildAges?: number;
  /** Which occupant slot(s) still need an age (e.g. ["child-0","child-2"]). */
  missingChildSlots?: string[];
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

const CHILD_WORD: Record<AppLanguage, string> = { tr: "Çocuk", de: "Kind", en: "Child" , es: "Child" };
/** Human list of missing child slots: "child-0","child-2" → "Çocuk 1, Çocuk 3". */
function childSlotList(d: CommercialPricingErrorDetail, lang: AppLanguage = "en"): string {
  const slots = d.missingChildSlots ?? [];
  if (slots.length === 0) return String(d.missingChildAges ?? 0);
  const word = CHILD_WORD[lang] ?? CHILD_WORD.en;
  return slots
    .map((slot) => {
      const m = /^child-(\d+)$/.exec(slot);
      return m ? `${word} ${Number(m[1]) + 1}` : slot;
    })
    .join(", ");
}

// Every code has a message in all three supported languages. Keep them
// actionable — say what the operator must do next.
const MESSAGES: Record<CommercialPricingErrorCode, Record<AppLanguage, Builder>> = {
  child_ages_required: {
    tr: (d) => `Otomatik fiyat için ${d.missingChildAges ?? 0} çocuğun yaşı eksik. Devam etmeden önce çocuk yaşlarını girin.`,
    de: (d) => `Für die automatische Preisberechnung fehlt bei ${d.missingChildAges ?? 0} Kind(ern) das Alter. Bitte die Kinderalter erfassen.`,
    en: (d) => `Automatic pricing needs the age of ${d.missingChildAges ?? 0} child(ren). Enter the child ages before continuing.`, es: (d) => `Automatic pricing needs the age of ${d.missingChildAges ?? 0} child(ren). Enter the child ages before continuing.` ,
  , es: (d) => `Automatic pricing needs the age of ${d.missingChildAges ?? 0} child(ren). Enter the child ages before continuing.` },
  child_age_missing: {
    tr: (d) => `Çocuk yaşı gerekli: ${childSlotList(d, "tr")}. Otomatik fiyat için bu çocuk(lar)ın yaşını girin.`,
    de: (d) => `Kinderalter erforderlich: ${childSlotList(d, "de")}. Bitte das Alter für die automatische Preisberechnung erfassen.`,
    en: (d) => `Child age required: ${childSlotList(d, "en")}. Enter the age of this child (these children) for automatic pricing.`,
  , es: (d) => `Child age required: ${childSlotList(d, "en")}. Enter the age of this child (these children) for automatic pricing.` },
  child_age_invalid: {
    tr: () => "Girilen çocuk yaşı geçersiz. Yaşı 0 veya daha büyük bir tam sayı olarak girin.",
    de: () => "Ungültiges Kinderalter. Bitte eine ganze Zahl ab 0 eingeben.",
    en: () => "Invalid child age. Enter a whole number of 0 or more.",
  , es: () => "Invalid child age. Enter a whole number of 0 or more." },
  child_count_mismatch: {
    tr: () => "Odaya girilen çocuk sayısı ile misafir kayıtlarındaki çocuk sayısı uyuşmuyor. Lütfen düzeltin.",
    de: () => "Die erfasste Kinderanzahl stimmt nicht mit den Gästedatensätzen überein. Bitte korrigieren.",
    en: () => "The child count does not match the occupant records. Please correct the occupancy data.",
  , es: () => "The child count does not match the occupant records. Please correct the occupancy data." },
  child_band_missing: {
    tr: () => "Bir çocuğun yaşı tanımlı yaş gruplarından hiçbirine uymuyor. Lütfen yaş gruplarını yapılandırın.",
    de: () => "Das Alter eines Kindes passt in keine konfigurierte Altersgruppe. Bitte Altersgruppen einrichten.",
    en: () => "A child's age is not covered by any configured age band. Please configure the age bands.",
  , es: () => "A child's age is not covered by any configured age band. Please configure the age bands." },
  rate_plan_required: {
    tr: () => "Otomatik fiyat için bir fiyat kodu seçilmelidir.",
    de: () => "Für die automatische Preisberechnung muss ein Preiscode gewählt werden.",
    en: () => "A price code is required for automatic pricing.",
  , es: () => "A price code is required for automatic pricing." },
  room_type_required: {
    tr: () => "Otomatik fiyat için oda tipi gereklidir.",
    de: () => "Für die automatische Preisberechnung ist ein Zimmertyp erforderlich.",
    en: () => "A room type is required for automatic pricing.",
  , es: () => "A room type is required for automatic pricing." },
  rate_setup_missing: {
    tr: () => "Otomatik fiyat için gerekli fiyat tanımları bulunamadı.",
    de: () => "Die für die automatische Preisberechnung nötige Preiskonfiguration wurde nicht gefunden.",
    en: () => "The rate configuration required for automatic pricing was not found.",
  , es: () => "The rate configuration required for automatic pricing was not found." },
  quote_unavailable: {
    tr: (d) => `Otomatik fiyat hesaplanamadı: ${list(d)}.`,
    de: (d) => `Automatischer Preis nicht verfügbar: ${list(d)}.`,
    en: (d) => `Automatic pricing is unavailable: ${list(d)}.`,
  , es: (d) => `Automatic pricing is unavailable: ${list(d)}.` },
  data_source_error: {
    tr: () => "Fiyat verileri yüklenemedi. Lütfen tekrar deneyin veya yöneticinize başvurun.",
    de: () => "Preisdaten konnten nicht geladen werden. Bitte erneut versuchen oder den Administrator kontaktieren.",
    en: () => "Pricing data could not be loaded. Please try again or contact your administrator.",
  , es: () => "Pricing data could not be loaded. Please try again or contact your administrator." },
  pricing_conflict: {
    tr: () => "Aynı önceliğe sahip birden fazla sözleşme/fiyat/kural bulundu. Lütfen birini açıkça seçin.",
    de: () => "Mehrere Verträge/Preise/Regeln mit gleicher Priorität gefunden. Bitte eine ausdrücklich wählen.",
    en: () => "More than one contract/price/rule matched at equal priority. Please pick one explicitly.",
  , es: () => "More than one contract/price/rule matched at equal priority. Please pick one explicitly." },
  explicit_contract_invalid: {
    tr: () => "Seçilen sözleşme geçersiz, pasif veya bu rezervasyon için uygun değil. Fiyatlandırma durduruldu.",
    de: () => "Der gewählte Vertrag ist ungültig, inaktiv oder für diese Reservierung nicht anwendbar. Preisberechnung gestoppt.",
    en: () => "The selected contract is invalid, inactive or not applicable to this reservation. Pricing stopped.",
  , es: () => "The selected contract is invalid, inactive or not applicable to this reservation. Pricing stopped." },
  explicit_rate_plan_invalid: {
    tr: () => "Seçilen fiyat kodu geçersiz veya bu rezervasyon için uygun değil. Fiyatlandırma durduruldu.",
    de: () => "Der gewählte Preiscode ist ungültig oder für diese Reservierung nicht anwendbar. Preisberechnung gestoppt.",
    en: () => "The selected price code is invalid or not applicable to this reservation. Pricing stopped.",
  , es: () => "The selected price code is invalid or not applicable to this reservation. Pricing stopped." },
  occupancy_rate_missing: {
    tr: () => "Bu doluluk senaryosu için sözleşme fiyatı tanımlı değil. Lütfen fiyatı yapılandırın.",
    de: () => "Für diese Belegung ist kein Vertragspreis konfiguriert. Bitte den Preis hinterlegen.",
    en: () => "No contract price is configured for this occupancy. Please configure the rate.",
  , es: () => "No contract price is configured for this occupancy. Please configure the rate." },
  child_rate_missing: {
    tr: () => "Bu çocuk için geçerli bir fiyat kuralı yok. Çocuk otomatik olarak ücretsiz sayılmaz.",
    de: () => "Für dieses Kind gibt es keine gültige Preisregel. Ein Kind wird nicht automatisch kostenlos.",
    en: () => "No applicable price rule for this child. A child is never silently free.",
  , es: () => "No applicable price rule for this child. A child is never silently free." },
  no_price: {
    tr: () => "Bu rezervasyon için geçerli bir ticari fiyat bulunamadı.",
    de: () => "Für diese Reservierung wurde kein gültiger kommerzieller Preis gefunden.",
    en: () => "No valid commercial price was found for this reservation.",
  , es: () => "No valid commercial price was found for this reservation." },
  pricing_not_found: {
    tr: () => "Bu rezervasyon için geçerli bir fiyat bulunamadı. Lütfen sözleşme/fiyat kodu seçin.",
    de: () => "Für diese Reservierung wurde kein gültiger Preis gefunden. Bitte Vertrag/Preiscode wählen.",
    en: () => "No valid price was found for this reservation. Please select a contract/price code.",
  , es: () => "No valid price was found for this reservation. Please select a contract/price code." },
  contract_invalid: {
    tr: () => "Seçilen sözleşme geçersiz, pasif, tarih dışı veya bu rezervasyona uygun değil. Fiyatlandırma durduruldu.",
    de: () => "Der gewählte Vertrag ist ungültig, inaktiv, außerhalb des Zeitraums oder nicht anwendbar. Preisberechnung gestoppt.",
    en: () => "The selected contract is invalid, inactive, out of date range or not applicable. Pricing stopped.",
  , es: () => "The selected contract is invalid, inactive, out of date range or not applicable. Pricing stopped." },
  rate_period_missing: {
    tr: () => "Bu tarihler için geçerli bir sözleşme fiyat dönemi tanımlı değil. Lütfen fiyat dönemini yapılandırın.",
    de: () => "Für diese Daten ist kein gültiger Vertragspreiszeitraum konfiguriert. Bitte den Preiszeitraum einrichten.",
    en: () => "No valid contract rate period is configured for these dates. Please configure the rate period.",
  , es: () => "No valid contract rate period is configured for these dates. Please configure the rate period." },
  currency_rate_missing: {
    tr: () => "Bu para birimi için geçerli bir kur bulunamadı. Lütfen kur tanımlayın.",
    de: () => "Für diese Währung wurde kein gültiger Wechselkurs gefunden. Bitte einen Kurs hinterlegen.",
    en: () => "No valid exchange rate was found for this currency. Please configure the rate.",
  , es: () => "No valid exchange rate was found for this currency. Please configure the rate." },
  zero_price_approval_required: {
    tr: () => "Sıfır tutarlı fiyat için onay gerekli. Ücretsiz konaklama ancak yetkili onayı ile kaydedilebilir.",
    de: () => "Ein Nullpreis erfordert eine Freigabe. Kostenlose Übernachtung nur mit Genehmigung speicherbar.",
    en: () => "A zero-amount price requires approval. Free accommodation can only be saved with authorization.",
  , es: () => "A zero-amount price requires approval. Free accommodation can only be saved with authorization." },
  pricing_changed: {
    tr: () => "Yeni girdilere göre fiyat değişti. Kaydetmeden önce yeni fiyatı onaylayın.",
    de: () => "Der Preis hat sich durch die neuen Eingaben geändert. Bitte den neuen Preis vor dem Speichern bestätigen.",
    en: () => "The price changed for the new inputs. Confirm the new price before saving.",
  , es: () => "The price changed for the new inputs. Confirm the new price before saving." },
  pricing_update_conflict: {
    tr: () => "Fiyat bu sırada başka biri tarafından değiştirildi. Lütfen yeniden yükleyip tekrar deneyin.",
    de: () => "Der Preis wurde inzwischen von jemand anderem geändert. Bitte neu laden und erneut versuchen.",
    en: () => "The price was changed by someone else in the meantime. Please reload and try again.",
  , es: () => "The price was changed by someone else in the meantime. Please reload and try again." },
  pricing_posted_locked: {
    tr: () => "Bu rezervasyonun geceleri folioya işlendi; fiyat yeniden hesaplanamaz. Önce ilgili folio kayıtlarını düzeltin.",
    de: () => "Nächte dieser Reservierung sind bereits auf das Konto gebucht; der Preis kann nicht neu berechnet werden. Bitte zuerst die Buchungen korrigieren.",
    en: () => "Nights of this reservation are already posted to the folio; the price cannot be recalculated. Correct the folio postings first.",
  , es: () => "Nights of this reservation are already posted to the folio; the price cannot be recalculated. Correct the folio postings first." },
  manual_price_not_allowed: {
    tr: () => "Bu otelde manuel fiyat girişi kapalı. Fiyat ticari yapılandırmadan hesaplanır.",
    de: () => "Manuelle Preiseingabe ist in diesem Hotel deaktiviert. Der Preis wird aus der kommerziellen Konfiguration berechnet.",
    en: () => "Manual price entry is disabled for this hotel. The price is derived from the commercial configuration.",
  , es: () => "Manual price entry is disabled for this hotel. The price is derived from the commercial configuration." },
  pricing_commit_unavailable: {
    tr: () => "Fiyat kaydı şu anda yapılandırılmamış (sunucu anahtarı eksik). Lütfen yöneticinize başvurun.",
    de: () => "Die Preisspeicherung ist derzeit nicht konfiguriert (Server-Schlüssel fehlt). Bitte den Administrator kontaktieren.",
    en: () => "Pricing commit is not configured (server key missing). Please contact your administrator.",
  , es: () => "Pricing commit is not configured (server key missing). Please contact your administrator." },
  invalid_night_payload: {
    tr: (d) => `Gecelik fiyat verisi geçersiz${d.reason ? ` (${d.reason})` : ""}.`,
    de: (d) => `Ungültige Nächte-Preisdaten${d.reason ? ` (${d.reason})` : ""}.`,
    en: (d) => `Invalid nightly pricing payload${d.reason ? ` (${d.reason})` : ""}.`,
  , es: (d) => `Invalid nightly pricing payload${d.reason ? ` (${d.reason})` : ""}.` },
  currency_invalid: {
    tr: () => "Geçersiz para birimi.",
    de: () => "Ungültige Währung.",
    en: () => "Invalid currency.",
  , es: () => "Invalid currency." },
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
