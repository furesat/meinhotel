// Typed errors for the atomic COMPLETE-BASKET Bar POS save (save_pos_basket).
//
// save_pos_basket commits an entire basket — catalog lines, authorized manual/
// custom-price lines, item notes and an order-level check note — all-or-nothing.
// Zod schemas and the server action return one of these stable CODES (never a
// language string); the server action resolves the code to a TR/DE/EN message.
// Raw PostgreSQL/RPC error text is mapped to a code here and never echoed.

import type { AppLanguage } from "@/lib/i18n";

export type BasketErrorCode =
  // Shape / catalog (shared with the catalog-only RPC).
  | "check_invalid"
  | "check_not_open"
  | "outlet_invalid"
  | "items_empty"
  | "too_many_lines"
  | "item_malformed"
  | "product_invalid"
  | "product_inactive"
  | "product_zero_price"
  | "revenue_code_unavailable"
  | "department_invalid"
  | "tax_rate_invalid"
  | "quantity_invalid"
  | "amount_overflow"
  | "note_too_long"
  | "check_note_too_long"
  // Catalog price override (owner/manager only).
  | "override_price_invalid"
  // Manual / custom-price lines (owner/manager only).
  | "manual_permission_denied"
  | "manual_malformed"
  | "manual_price_invalid"
  | "manual_revenue_required"
  | "manual_tax_rate_invalid"
  | "manual_department_invalid"
  | "manual_revenue_code_invalid"
  // Authorization / idempotency.
  | "permission_denied"
  | "idempotency_conflict"
  | "idempotency_key_invalid"
  // Client-only: capability absent but the basket needs the atomic path.
  | "mixed_basket_requires_update"
  // Client-only: a demo/sample catalog item cannot post to a real folio.
  | "demo_not_postable"
  | "atomic_unavailable"
  | "failed";

const CODES = new Set<string>([
  "check_invalid",
  "check_not_open",
  "outlet_invalid",
  "items_empty",
  "too_many_lines",
  "item_malformed",
  "product_invalid",
  "product_inactive",
  "product_zero_price",
  "revenue_code_unavailable",
  "department_invalid",
  "tax_rate_invalid",
  "quantity_invalid",
  "amount_overflow",
  "note_too_long",
  "check_note_too_long",
  "override_price_invalid",
  "manual_permission_denied",
  "manual_malformed",
  "manual_price_invalid",
  "manual_revenue_required",
  "manual_tax_rate_invalid",
  "manual_department_invalid",
  "manual_revenue_code_invalid",
  "permission_denied",
  "idempotency_conflict",
  "idempotency_key_invalid",
  "mixed_basket_requires_update",
  "demo_not_postable",
  "atomic_unavailable",
  "failed",
]);

export function asBasketErrorCode(value: string | undefined | null): BasketErrorCode {
  return value && CODES.has(value) ? (value as BasketErrorCode) : "failed";
}

/**
 * Map a raw RPC/Postgres error to a typed code WITHOUT echoing raw text. The RPC
 * raises explicit markers (`pos_*`, `folio_idempotency_*`, `financial_transaction_
 * forbidden`). Manual-line markers are more specific than the generic 42501 gate,
 * so they are matched FIRST. A missing-function/schema-cache error means the
 * migration is not applied yet → `atomic_unavailable`.
 */
export function mapBasketError(raw: string): BasketErrorCode {
  // Manual/override specifics (must precede the generic permission/42501 test).
  if (/pos_manual_forbidden/i.test(raw)) return "manual_permission_denied";
  if (/pos_manual_malformed/i.test(raw)) return "manual_malformed";
  if (/pos_manual_price_invalid/i.test(raw)) return "manual_price_invalid";
  if (/pos_manual_revenue_required/i.test(raw)) return "manual_revenue_required";
  if (/pos_manual_revenue_invalid/i.test(raw)) return "manual_revenue_code_invalid";
  if (/pos_manual_tax_invalid/i.test(raw)) return "manual_tax_rate_invalid";
  if (/pos_manual_department_invalid/i.test(raw)) return "manual_department_invalid";
  if (/pos_override_price_invalid/i.test(raw)) return "override_price_invalid";
  // Check / outlet.
  if (/pos_check_not_open/i.test(raw)) return "check_not_open";
  if (/pos_check_invalid/i.test(raw)) return "check_invalid";
  if (/pos_outlet_invalid/i.test(raw)) return "outlet_invalid";
  // Basket shape.
  if (/pos_basket_empty/i.test(raw)) return "items_empty";
  if (/pos_basket_too_many/i.test(raw)) return "too_many_lines";
  if (/pos_line_malformed/i.test(raw)) return "item_malformed";
  // check-note overflow must precede the generic note-too-long test.
  if (/pos_check_note_too_long/i.test(raw)) return "check_note_too_long";
  if (/pos_note_too_long/i.test(raw)) return "note_too_long";
  // Catalog resolution.
  if (/pos_product_invalid/i.test(raw)) return "product_invalid";
  if (/pos_product_inactive/i.test(raw)) return "product_inactive";
  if (/pos_product_zero_price/i.test(raw)) return "product_zero_price";
  if (/pos_revenue_code_unavailable/i.test(raw)) return "revenue_code_unavailable";
  if (/pos_department_invalid/i.test(raw)) return "department_invalid";
  if (/pos_tax_rate_invalid/i.test(raw)) return "tax_rate_invalid";
  if (/pos_quantity_invalid/i.test(raw)) return "quantity_invalid";
  if (/pos_amount_overflow/i.test(raw)) return "amount_overflow";
  // Idempotency.
  if (/folio_idempotency_conflict/i.test(raw)) return "idempotency_conflict";
  if (/folio_idempotency_key_required/i.test(raw)) return "idempotency_key_invalid";
  // Authorization (generic 42501).
  if (/financial_transaction_forbidden|permission_denied|42501/i.test(raw)) return "permission_denied";
  // Missing RPC / not migrated yet → the caller must NOT silently fall back.
  if (/does not exist|undefined function|could not find the function|schema cache|PGRST202|42883/i.test(raw)) return "atomic_unavailable";
  return "failed";
}

const tr: Record<BasketErrorCode, string> = {
  check_invalid: "POS adisyonu geçersiz.",
  check_not_open: "Bu adisyon açık değil; kalem eklenemez.",
  outlet_invalid: "Satış noktası geçersiz veya pasif.",
  items_empty: "Sepet boş.",
  too_many_lines: "Tek seferde çok fazla kalem gönderildi.",
  item_malformed: "Kalem bilgisi hatalı.",
  product_invalid: "Ürün geçersiz.",
  product_inactive: "Ürün pasif.",
  product_zero_price: "Ürün fiyatı tanımlı değil.",
  revenue_code_unavailable: "Ürünün gelir kodu pasif veya folyoya işlenemiyor.",
  department_invalid: "Ürünün departmanı geçersiz veya pasif.",
  tax_rate_invalid: "Ürünün vergi oranı geçersiz veya pasif.",
  quantity_invalid: "Adet geçersiz.",
  amount_overflow: "Tutar sınırların dışında.",
  note_too_long: "Not çok uzun.",
  check_note_too_long: "Adisyon notu desteklenen uzunluğu aşıyor.",
  override_price_invalid: "Girilen özel fiyat geçersiz.",
  manual_permission_denied: "Elle fiyat/özel fiyat girişi yalnızca yönetici veya sahibi tarafından yapılabilir.",
  manual_malformed: "Elle kalem bilgisi hatalı.",
  manual_price_invalid: "Elle girilen fiyat geçersiz.",
  manual_revenue_required: "Elle kalem için gelir kodu seçilmelidir.",
  manual_tax_rate_invalid: "Gelir kodunun vergi oranı geçersiz veya pasif.",
  manual_department_invalid: "Gelir kodunun departmanı geçersiz veya pasif.",
  manual_revenue_code_invalid: "Seçilen gelir kodu geçersiz veya folyoya işlenemiyor.",
  permission_denied: "Bu işlem için yetkiniz yok.",
  idempotency_conflict: "Bu işlem anahtarı farklı bir sepetle zaten kullanılmış.",
  idempotency_key_invalid: "İşlem anahtarı geçersiz.",
  mixed_basket_requires_update: "Elle fiyat veya not içeren sepet için veritabanı güncellemesi henüz uygulanmamış.",
  demo_not_postable: "Örnek (demo) ürünler gerçek folyoya işlenemez; önce menüyü tanımlayın.",
  atomic_unavailable: "Atomik sepet işlemi için veritabanı güncellemesi henüz uygulanmamış.",
  failed: "İşlem tamamlanamadı. Lütfen tekrar deneyin.",
};

const de: Record<BasketErrorCode, string> = {
  check_invalid: "POS-Rechnung ungültig.",
  check_not_open: "Diese Rechnung ist nicht offen; keine Position möglich.",
  outlet_invalid: "Outlet ungültig oder inaktiv.",
  items_empty: "Warenkorb ist leer.",
  too_many_lines: "Zu viele Positionen auf einmal.",
  item_malformed: "Positionsdaten fehlerhaft.",
  product_invalid: "Artikel ungültig.",
  product_inactive: "Artikel inaktiv.",
  product_zero_price: "Artikelpreis nicht definiert.",
  revenue_code_unavailable: "Der Erlöscode des Artikels ist inaktiv oder nicht folio-fähig.",
  department_invalid: "Die Abteilung des Artikels ist ungültig oder inaktiv.",
  tax_rate_invalid: "Der Steuersatz des Artikels ist ungültig oder inaktiv.",
  quantity_invalid: "Menge ungültig.",
  amount_overflow: "Betrag außerhalb des zulässigen Bereichs.",
  note_too_long: "Notiz zu lang.",
  check_note_too_long: "Die Rechnungsnotiz überschreitet die zulässige Länge.",
  override_price_invalid: "Der eingegebene Sonderpreis ist ungültig.",
  manual_permission_denied: "Manuelle Preis-/Sonderpreiseingabe ist nur für Eigentümer oder Manager erlaubt.",
  manual_malformed: "Manuelle Positionsdaten fehlerhaft.",
  manual_price_invalid: "Manuell eingegebener Preis ungültig.",
  manual_revenue_required: "Für eine manuelle Position muss ein Erlöscode gewählt werden.",
  manual_tax_rate_invalid: "Der Steuersatz des Erlöscodes ist ungültig oder inaktiv.",
  manual_department_invalid: "Die Abteilung des Erlöscodes ist ungültig oder inaktiv.",
  manual_revenue_code_invalid: "Gewählter Erlöscode ungültig oder nicht folio-fähig.",
  permission_denied: "Keine Berechtigung für diese Aktion.",
  idempotency_conflict: "Dieses Vorgangs-Token wurde bereits mit anderem Warenkorb verwendet.",
  idempotency_key_invalid: "Vorgangs-Token ungültig.",
  mixed_basket_requires_update: "Datenbank-Update für Warenkörbe mit manuellem Preis oder Notiz noch nicht angewendet.",
  demo_not_postable: "Demo-Artikel können nicht auf ein echtes Folio gebucht werden; bitte zuerst die Speisekarte anlegen.",
  atomic_unavailable: "Datenbank-Update für atomare Warenkorbbuchung noch nicht angewendet.",
  failed: "Aktion nicht abgeschlossen. Bitte erneut versuchen.",
};

const en: Record<BasketErrorCode, string> = {
  check_invalid: "POS check invalid.",
  check_not_open: "This check is not open; no items can be added.",
  outlet_invalid: "Outlet is invalid or inactive.",
  items_empty: "The cart is empty.",
  too_many_lines: "Too many lines in one request.",
  item_malformed: "Malformed line data.",
  product_invalid: "Invalid product.",
  product_inactive: "Inactive product.",
  product_zero_price: "Product has no price.",
  revenue_code_unavailable: "The product's revenue code is inactive or cannot post to a folio.",
  department_invalid: "The product's department is invalid or inactive.",
  tax_rate_invalid: "The product's tax rate is invalid or inactive.",
  quantity_invalid: "Invalid quantity.",
  amount_overflow: "Amount out of range.",
  note_too_long: "Note is too long.",
  check_note_too_long: "The check note exceeds the supported length.",
  override_price_invalid: "The custom price is invalid.",
  manual_permission_denied: "Manual/custom pricing is limited to owners or managers.",
  manual_malformed: "Malformed manual line data.",
  manual_price_invalid: "The manually entered price is invalid.",
  manual_revenue_required: "A manual line requires a revenue code.",
  manual_tax_rate_invalid: "The revenue code's tax rate is invalid or inactive.",
  manual_department_invalid: "The revenue code's department is invalid or inactive.",
  manual_revenue_code_invalid: "The selected revenue code is invalid or cannot post to a folio.",
  permission_denied: "You don't have permission for this action.",
  idempotency_conflict: "This operation token was already used with a different basket.",
  idempotency_key_invalid: "Invalid operation token.",
  mixed_basket_requires_update: "The database update for baskets with manual pricing or notes is not applied yet.",
  demo_not_postable: "Demo/sample items can't post to a real folio; define your menu first.",
  atomic_unavailable: "The database update for atomic basket posting is not applied yet.",
  failed: "Could not complete the action. Please try again.",
};

const es: Record<BasketErrorCode, string> = {
  check_invalid: "POS check invalid.",
  check_not_open: "This check is not open; no items can be added.",
  outlet_invalid: "Outlet is invalid or inactive.",
  items_empty: "The cart is empty.",
  too_many_lines: "Too many lines in one request.",
  item_malformed: "Malformed line data.",
  product_invalid: "Invalid product.",
  product_inactive: "Inactive product.",
  product_zero_price: "Product has no price.",
  revenue_code_unavailable: "The product's revenue code is inactive or cannot post to a folio.",
  department_invalid: "The product's department is invalid or inactive.",
  tax_rate_invalid: "The product's tax rate is invalid or inactive.",
  quantity_invalid: "Invalid quantity.",
  amount_overflow: "Amount out of range.",
  note_too_long: "Note is too long.",
  check_note_too_long: "The check note exceeds the supported length.",
  override_price_invalid: "The custom price is invalid.",
  manual_permission_denied: "Manual/custom pricing is limited to owners or managers.",
  manual_malformed: "Malformed manual line data.",
  manual_price_invalid: "The manually entered price is invalid.",
  manual_revenue_required: "A manual line requires a revenue code.",
  manual_tax_rate_invalid: "The revenue code's tax rate is invalid or inactive.",
  manual_department_invalid: "The revenue code's department is invalid or inactive.",
  manual_revenue_code_invalid: "The selected revenue code is invalid or cannot post to a folio.",
  permission_denied: "You don't have permission for this action.",
  idempotency_conflict: "This operation token was already used with a different basket.",
  idempotency_key_invalid: "Invalid operation token.",
  mixed_basket_requires_update: "The database update for baskets with manual pricing or notes is not applied yet.",
  demo_not_postable: "Demo/sample items can't post to a real folio; define your menu first.",
  atomic_unavailable: "The database update for atomic basket posting is not applied yet.",
  failed: "Could not complete the action. Please try again.",
};

const dictionaries: Record<AppLanguage, Record<BasketErrorCode, string>> = { de, en, es, tr };

export function basketMessage(language: AppLanguage, code: BasketErrorCode): string {
  return (dictionaries[language] ?? tr)[code];
}
