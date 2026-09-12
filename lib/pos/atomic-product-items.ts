// Typed errors for the atomic Bar POS product-item posting (add_pos_product_items).
//
// Zod schemas and the server action return one of these stable CODES (never a
// language string); the server action resolves the code to a TR/DE/EN message.
// Raw PostgreSQL/RPC error text is mapped to a code here and never echoed.

import type { AppLanguage } from "@/lib/i18n";

export type AtomicItemsErrorCode =
  | "check_invalid"
  | "check_not_open"
  | "items_empty"
  | "too_many_lines"
  | "item_malformed"
  | "product_invalid"
  | "product_inactive"
  | "product_zero_price"
  | "revenue_code_unavailable"
  | "department_invalid"
  | "tax_rate_invalid"
  | "outlet_invalid"
  | "quantity_invalid"
  | "amount_overflow"
  | "permission_denied"
  | "idempotency_conflict"
  | "idempotency_key_invalid"
  | "atomic_unavailable"
  | "failed";

const CODES = new Set<string>([
  "check_invalid",
  "check_not_open",
  "items_empty",
  "too_many_lines",
  "item_malformed",
  "product_invalid",
  "product_inactive",
  "product_zero_price",
  "revenue_code_unavailable",
  "department_invalid",
  "tax_rate_invalid",
  "outlet_invalid",
  "quantity_invalid",
  "amount_overflow",
  "permission_denied",
  "idempotency_conflict",
  "idempotency_key_invalid",
  "atomic_unavailable",
  "failed",
]);

export function asAtomicItemsErrorCode(value: string | undefined | null): AtomicItemsErrorCode {
  return value && CODES.has(value) ? (value as AtomicItemsErrorCode) : "failed";
}

/**
 * Map a raw RPC/Postgres error to a typed code WITHOUT echoing raw text. The RPC
 * raises explicit markers (`pos_*`, `folio_idempotency_*`, `financial_transaction_
 * forbidden`); a missing-function/schema-cache error means the migration is not
 * applied yet → `atomic_unavailable` (the caller then uses the legacy path).
 */
export function mapAtomicItemsError(raw: string): AtomicItemsErrorCode {
  if (/pos_check_not_open/i.test(raw)) return "check_not_open";
  if (/pos_check_invalid/i.test(raw)) return "check_invalid";
  if (/pos_items_empty/i.test(raw)) return "items_empty";
  if (/pos_items_too_many/i.test(raw)) return "too_many_lines";
  if (/pos_item_malformed/i.test(raw)) return "item_malformed";
  if (/pos_product_invalid/i.test(raw)) return "product_invalid";
  if (/pos_product_inactive/i.test(raw)) return "product_inactive";
  if (/pos_product_zero_price/i.test(raw)) return "product_zero_price";
  if (/pos_revenue_code_unavailable/i.test(raw)) return "revenue_code_unavailable";
  if (/pos_department_invalid/i.test(raw)) return "department_invalid";
  if (/pos_tax_rate_invalid/i.test(raw)) return "tax_rate_invalid";
  if (/pos_outlet_invalid/i.test(raw)) return "outlet_invalid";
  if (/pos_quantity_invalid/i.test(raw)) return "quantity_invalid";
  if (/pos_amount_overflow/i.test(raw)) return "amount_overflow";
  if (/folio_idempotency_conflict/i.test(raw)) return "idempotency_conflict";
  if (/folio_idempotency_key_required/i.test(raw)) return "idempotency_key_invalid";
  if (/financial_transaction_forbidden|permission_denied|42501/i.test(raw)) return "permission_denied";
  // Missing RPC / not migrated yet → fall back to the legacy per-line path.
  if (/does not exist|undefined function|could not find the function|schema cache|PGRST202|42883/i.test(raw)) return "atomic_unavailable";
  return "failed";
}

const tr: Record<AtomicItemsErrorCode, string> = {
  check_invalid: "POS adisyonu geçersiz.",
  check_not_open: "Bu adisyon açık değil; kalem eklenemez.",
  items_empty: "Sepet boş.",
  too_many_lines: "Tek seferde çok fazla kalem gönderildi.",
  item_malformed: "Kalem bilgisi hatalı.",
  product_invalid: "Ürün geçersiz.",
  product_inactive: "Ürün pasif.",
  product_zero_price: "Ürün fiyatı tanımlı değil.",
  revenue_code_unavailable: "Ürünün gelir kodu pasif veya folyoya işlenemiyor.",
  department_invalid: "Ürünün departmanı geçersiz veya pasif.",
  tax_rate_invalid: "Ürünün vergi oranı geçersiz veya pasif.",
  outlet_invalid: "Satış noktası geçersiz veya pasif.",
  quantity_invalid: "Adet geçersiz.",
  amount_overflow: "Tutar sınırların dışında.",
  permission_denied: "Bu işlem için yetkiniz yok.",
  idempotency_conflict: "Bu işlem anahtarı farklı bir içerikle zaten kullanılmış.",
  idempotency_key_invalid: "İşlem anahtarı geçersiz.",
  atomic_unavailable: "Atomik ürün işlemi için veritabanı güncellemesi henüz uygulanmamış.",
  failed: "İşlem tamamlanamadı. Lütfen tekrar deneyin.",
};

const de: Record<AtomicItemsErrorCode, string> = {
  check_invalid: "POS-Rechnung ungültig.",
  check_not_open: "Diese Rechnung ist nicht offen; keine Position möglich.",
  items_empty: "Warenkorb ist leer.",
  too_many_lines: "Zu viele Positionen auf einmal.",
  item_malformed: "Positionsdaten fehlerhaft.",
  product_invalid: "Artikel ungültig.",
  product_inactive: "Artikel inaktiv.",
  product_zero_price: "Artikelpreis nicht definiert.",
  revenue_code_unavailable: "Der Erlöscode des Artikels ist inaktiv oder nicht folio-fähig.",
  department_invalid: "Die Abteilung des Artikels ist ungültig oder inaktiv.",
  tax_rate_invalid: "Der Steuersatz des Artikels ist ungültig oder inaktiv.",
  outlet_invalid: "Outlet ungültig oder inaktiv.",
  quantity_invalid: "Menge ungültig.",
  amount_overflow: "Betrag außerhalb des zulässigen Bereichs.",
  permission_denied: "Keine Berechtigung für diese Aktion.",
  idempotency_conflict: "Dieses Vorgangs-Token wurde bereits mit anderem Inhalt verwendet.",
  idempotency_key_invalid: "Vorgangs-Token ungültig.",
  atomic_unavailable: "Datenbank-Update für atomare Artikelbuchung noch nicht angewendet.",
  failed: "Aktion nicht abgeschlossen. Bitte erneut versuchen.",
};

const en: Record<AtomicItemsErrorCode, string> = {
  check_invalid: "POS check invalid.",
  check_not_open: "This check is not open; no items can be added.",
  items_empty: "The cart is empty.",
  too_many_lines: "Too many lines in one request.",
  item_malformed: "Malformed line data.",
  product_invalid: "Invalid product.",
  product_inactive: "Inactive product.",
  product_zero_price: "Product has no price.",
  revenue_code_unavailable: "The product's revenue code is inactive or cannot post to a folio.",
  department_invalid: "The product's department is invalid or inactive.",
  tax_rate_invalid: "The product's tax rate is invalid or inactive.",
  outlet_invalid: "Outlet is invalid or inactive.",
  quantity_invalid: "Invalid quantity.",
  amount_overflow: "Amount out of range.",
  permission_denied: "You don't have permission for this action.",
  idempotency_conflict: "This operation token was already used with different content.",
  idempotency_key_invalid: "Invalid operation token.",
  atomic_unavailable: "The database update for atomic item posting is not applied yet.",
  failed: "Could not complete the action. Please try again.",
};

const es: Record<AtomicItemsErrorCode, string> = {
  check_invalid: "POS check invalid.",
  check_not_open: "This check is not open; no items can be added.",
  items_empty: "The cart is empty.",
  too_many_lines: "Too many lines in one request.",
  item_malformed: "Malformed line data.",
  product_invalid: "Invalid product.",
  product_inactive: "Inactive product.",
  product_zero_price: "Product has no price.",
  revenue_code_unavailable: "The product's revenue code is inactive or cannot post to a folio.",
  department_invalid: "The product's department is invalid or inactive.",
  tax_rate_invalid: "The product's tax rate is invalid or inactive.",
  outlet_invalid: "Outlet is invalid or inactive.",
  quantity_invalid: "Invalid quantity.",
  amount_overflow: "Amount out of range.",
  permission_denied: "You don't have permission for this action.",
  idempotency_conflict: "This operation token was already used with different content.",
  idempotency_key_invalid: "Invalid operation token.",
  atomic_unavailable: "The database update for atomic item posting is not applied yet.",
  failed: "Could not complete the action. Please try again.",
};

const dictionaries: Record<AppLanguage, Record<AtomicItemsErrorCode, string>> = { de, en, es, tr };

export function atomicItemsMessage(language: AppLanguage, code: AtomicItemsErrorCode): string {
  return (dictionaries[language] ?? tr)[code];
}
