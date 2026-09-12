// Typed, translated feedback for accommodation posting.
//
// WHY THIS EXISTS
// Posting a night is a Server Action that redirects back to the reservation
// screen. When the RPC failed, the action redirected anyway and the operator saw
// nothing but a page refresh — the exact production symptom of the missing
// pricing migrations: "Full post refreshes the page but creates no folio
// charge". Every outcome now resolves to a code here, and the reservation screen
// renders it as a red (failure) or green (success) banner.
//
// Like lib/commercial-pricing/errors.ts these messages never carry raw Postgres
// text, SQL signatures or stack traces. The DB error CODE may be attached as a
// short technical suffix (`[42703]`) so the owner can quote it in a bug report
// without the message turning into a SQL dump.

import type { AppLanguage } from "@/lib/i18n";
import { formatMoneyCents } from "@/lib/invoices/money";

export type ReservationPostingErrorCode =
  /** The pricing migrations are missing or half-applied on this database. */
  | "pricing_schema_unavailable"
  /** Posting a single accommodation night was rejected by the database. */
  | "accommodation_posting_failed"
  /** Posting the whole stay was rejected by the database. */
  | "full_stay_posting_failed"
  /** The reservation's folio is locked (checked out / invoiced). */
  | "folio_locked"
  /** Nothing to do: the night(s) were already posted. */
  | "already_posted";

export type ReservationPostingErrorDetail = {
  /** Postgres/PostgREST error code, e.g. "42703" or "PGRST202". Never SQL text. */
  code?: string;
};

/** Postgres/PostgREST codes that mean "the schema is not what the code expects". */
const SCHEMA_CODES = new Set([
  "42883", // undefined_function  — the RPC was never created
  "42P01", // undefined_table     — reservation_pricing/night_prices missing
  "42703", // undefined_column    — the broken touch trigger writes updated_by
  "PGRST202", // function not found in the PostgREST schema cache
  "PGRST204", // column not found in the PostgREST schema cache
]);

const SCHEMA_PATTERNS = [
  /has no field "updated_by"/i,
  /could not find the function/i,
  /schema cache/i,
  /does not exist/i,
  /relation .* does not exist/i,
];

const FOLIO_LOCKED_CODES = new Set(["PT423"]);

export type PostingScope = "night" | "full_stay";

export type RpcErrorLike = { code?: string | null; message?: string | null } | null | undefined;

/**
 * Map a Supabase RPC error onto a typed posting outcome. The scope decides which
 * of the two generic failures is reported, so the banner always says WHICH
 * action failed.
 */
export function classifyPostingError(
  error: RpcErrorLike,
  scope: PostingScope,
): { code: ReservationPostingErrorCode; detail: ReservationPostingErrorDetail } {
  const code = error?.code ?? "";
  const message = error?.message ?? "";
  const detail: ReservationPostingErrorDetail = { code: code || undefined };
  if (SCHEMA_CODES.has(code) || SCHEMA_PATTERNS.some((p) => p.test(message))) {
    return { code: "pricing_schema_unavailable", detail };
  }
  if (FOLIO_LOCKED_CODES.has(code) || /folio_locked/i.test(message)) {
    return { code: "folio_locked", detail };
  }
  return {
    code: scope === "night" ? "accommodation_posting_failed" : "full_stay_posting_failed",
    detail,
  };
}

type Builder = (detail: ReservationPostingErrorDetail) => string;

/** `[42703]` — a technical hint only, appended when the DB gave us a code. */
function suffix(detail: ReservationPostingErrorDetail): string {
  return detail.code ? ` [${detail.code}]` : "";
}

const MESSAGES: Record<ReservationPostingErrorCode, Record<AppLanguage, Builder>> = {
  pricing_schema_unavailable: {
    tr: (d) =>
      `Fiyat/folyo şeması bu veritabanında eksik veya yarım kurulmuş; konaklama işlenemedi. Bekleyen Supabase migration'larını tarih sırasıyla uygulayın.${suffix(d)}`,
    de: (d) =>
      `Das Preis-/Folio-Schema fehlt auf dieser Datenbank oder ist unvollständig; die Übernachtung konnte nicht gebucht werden. Bitte die offenen Supabase-Migrationen in Zeitstempel-Reihenfolge anwenden.${suffix(d)}`,
    en: (d) =>
      `The pricing/folio schema is missing or half-applied on this database, so the accommodation could not be posted. Apply the pending Supabase migrations in timestamp order.${suffix(d)}`, es: (d) =>
      `The pricing/folio schema is missing or half-applied on this database, so the accommodation could not be posted. Apply the pending Supabase migrations in timestamp order.${suffix(d)}` ,
  , es: (d) =>
      `The pricing/folio schema is missing or half-applied on this database, so the accommodation could not be posted. Apply the pending Supabase migrations in timestamp order.${suffix(d)}` },
  accommodation_posting_failed: {
    tr: (d) => `Konaklama gecesi folyoya işlenemedi. Hiçbir folyo kaydı oluşturulmadı; tekrar deneyin.${suffix(d)}`,
    de: (d) => `Die Übernachtung konnte nicht auf das Folio gebucht werden. Es wurde keine Folio-Buchung erstellt; bitte erneut versuchen.${suffix(d)}`,
    en: (d) => `The accommodation night could not be posted to the folio. No folio entry was created; please try again.${suffix(d)}`,
  , es: (d) => `The accommodation night could not be posted to the folio. No folio entry was created; please try again.${suffix(d)}` },
  full_stay_posting_failed: {
    tr: (d) => `Tüm konaklama folyoya işlenemedi. Hiçbir gece işlenmedi (işlem geri alındı); tekrar deneyin.${suffix(d)}`,
    de: (d) => `Der gesamte Aufenthalt konnte nicht gebucht werden. Keine Nacht wurde gebucht (alles zurückgerollt); bitte erneut versuchen.${suffix(d)}`,
    en: (d) => `The full stay could not be posted. No night was posted (everything was rolled back); please try again.${suffix(d)}`,
  , es: (d) => `The full stay could not be posted. No night was posted (everything was rolled back); please try again.${suffix(d)}` },
  folio_locked: {
    tr: () => "Bu rezervasyonun folyosu kilitli (çıkış yapılmış veya faturalanmış). Önce folyoyu açın, sonra işleyin.",
    de: () => "Das Folio dieser Reservierung ist gesperrt (ausgecheckt oder fakturiert). Bitte zuerst das Folio öffnen und dann buchen.",
    en: () => "This reservation's folio is locked (checked out or invoiced). Reopen the folio before posting.",
  , es: () => "This reservation's folio is locked (checked out or invoiced). Reopen the folio before posting." },
  already_posted: {
    tr: () => "Bu geceler zaten folyoya işlenmiş. Yeni bir folyo kaydı oluşturulmadı.",
    de: () => "Diese Nächte sind bereits auf das Folio gebucht. Es wurde keine neue Folio-Buchung erstellt.",
    en: () => "These nights are already posted to the folio. No new folio entry was created.",
  , es: () => "These nights are already posted to the folio. No new folio entry was created." },
};

export function reservationPostingMessage(
  code: ReservationPostingErrorCode,
  lang: AppLanguage,
  detail: ReservationPostingErrorDetail = {},
): string {
  const byLang = MESSAGES[code];
  const builder = byLang?.[lang] ?? byLang?.en;
  return builder ? builder(detail) : reservationPostingMessage("accommodation_posting_failed", "en", detail);
}

export type PostingSuccessSummary = {
  /** Nights that produced a folio charge. */
  nightsPosted: number;
  /** Sum of every posted night, in cents. */
  totalCents: number;
  /** Nights priced at zero: marked posted, deliberately given no folio charge. */
  zeroPriceSkipped: number;
  currency: string;
};

const SUCCESS: Record<AppLanguage, (s: PostingSuccessSummary, money: string) => string> = {
  tr: (s, money) =>
    `${s.nightsPosted} gece folyoya işlendi · toplam ${money}` +
    (s.zeroPriceSkipped > 0 ? ` · ${s.zeroPriceSkipped} sıfır tutarlı gece atlandı` : ""),
  de: (s, money) =>
    `${s.nightsPosted} Nacht/Nächte gebucht · Summe ${money}` +
    (s.zeroPriceSkipped > 0 ? ` · ${s.zeroPriceSkipped} Nacht/Nächte mit Nullpreis übersprungen` : ""),
  en: (s, money) =>
    `${s.nightsPosted} night(s) posted · total ${money}` +
    (s.zeroPriceSkipped > 0 ? ` · ${s.zeroPriceSkipped} zero-price night(s) skipped` : ""),
, es: (s, money) =>
    `${s.nightsPosted} night(s) posted · total ${money}` +
    (s.zeroPriceSkipped > 0 ? ` · ${s.zeroPriceSkipped} zero-price night(s) skipped` : "") };

/**
 * "3 gece folyoya işlendi · toplam 300,00 € · 1 sıfır tutarlı gece atlandı."
 *
 * A stay where every night was already posted has nothing to report as new work,
 * so it resolves to the `already_posted` notice instead of "0 nights posted".
 */
export function reservationPostingSuccessMessage(
  summary: PostingSuccessSummary,
  lang: AppLanguage,
): string {
  if (summary.nightsPosted === 0 && summary.zeroPriceSkipped === 0) {
    return reservationPostingMessage("already_posted", lang);
  }
  const builder = SUCCESS[lang] ?? SUCCESS.en;
  return builder(summary, formatMoneyCents(summary.totalCents, summary.currency));
}

/**
 * Read the summary out of what post_full_reservation_stay returned. The RPC
 * reports `folio_entry_ids` (one per charged night), `zero_price_nights` (priced
 * at zero, deliberately uncharged) and the authoritative `posted_amount_cents`.
 */
export function summarizeFullStayResult(
  result: unknown,
  currency: string,
): PostingSuccessSummary & { idempotentReplay: boolean } {
  const row = (result ?? {}) as Record<string, unknown>;
  const entries = Array.isArray(row.folio_entry_ids) ? row.folio_entry_ids : [];
  const zero = Array.isArray(row.zero_price_nights) ? row.zero_price_nights : [];
  const nightIds = Array.isArray(row.night_ids) ? row.night_ids : [];
  return {
    nightsPosted: entries.length,
    zeroPriceSkipped: zero.length,
    totalCents: Number(row.posted_amount_cents ?? 0),
    currency,
    idempotentReplay: nightIds.length === 0 || row.idempotent_replay === true,
  };
}

/** The same summary for a single night: it either charged the folio, or it was free. */
export function summarizeNightResult(
  result: unknown,
  finalCents: number,
  currency: string,
): PostingSuccessSummary & { idempotentReplay: boolean } {
  const row = (result ?? {}) as Record<string, unknown>;
  const zeroAmount = row.zero_amount === true || finalCents === 0;
  return {
    nightsPosted: zeroAmount ? 0 : 1,
    zeroPriceSkipped: zeroAmount ? 1 : 0,
    totalCents: zeroAmount ? 0 : finalCents,
    currency,
    idempotentReplay: row.idempotent_replay === true,
  };
}
