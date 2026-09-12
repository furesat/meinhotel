// Typed application errors for front-office authorization and safety flows.
// Raw Postgres/Supabase text is never shown to operators. Callers may resolve
// every stable code in the active PMS language.

import type { SupportedLocale } from "@/lib/localization/registry";

export type AppErrorCode =
  | "permission_denied"
  | "role_not_allowed"
  | "rpc_role_forbidden"
  | "direct_update_forbidden"
  | "room_field_update_forbidden"
  | "membership_hierarchy_violation"
  | "last_owner_required"
  | "owner_transfer_required"
  | "reservation_not_pristine"
  | "reservation_has_financial_history"
  | "reservation_has_stay_history"
  | "reservation_has_pos_history"
  | "reservation_has_statutory_history"
  | "cancellation_reason_required"
  | "invalid_status_transition"
  | "invalid_delete_confirmation"
  | "checkout_balance_due"
  | "checkout_override_forbidden"
  | "checkout_override_reason_required"
  | "migration_unavailable"
  | "capability_version_too_old"
  | "capability_unavailable"
  | "profile_persistence_unavailable"
  | "reservation_create_forbidden"
  | "reservation_direct_insert_forbidden"
  | "checkout_must_use_checkout_rpc"
  | "folio_direct_insert_forbidden"
  | "invoice_draft_forbidden"
  | "invoice_item_forbidden"
  | "invoice_payload_invalid"
  | "invoice_reservation_invalid"
  | "batch_housekeeping_failed"
  | "migration_prerequisite_missing"
  | "capability_version_regression"
  | "folio_rpc_required"
  | "folio_locked"
  | "folio_idempotency_key_required"
  | "folio_idempotency_conflict"
  | "folio_source_invalid"
  | "invoice_issue_rpc_required"
  | "credit_note_rpc_required"
  | "invoice_fiscal_field_forbidden"
  | "payment_rpc_required"
  | "capability_version_downgrade"
  | "financial_transaction_forbidden"
  | "folio_target_guest_invalid"
  | "folio_correction_reason_required"
  | "pos_idempotency_key_required"
  | "pos_idempotency_key_mismatch"
  | "pos_item_invalid"
  | "pos_quantity_invalid"
  | "folio_transfer_invalid"
  | "folio_transfer_same_target"
  | "folio_transfer_exceeds_remaining"
  | "folio_correction_exceeds_remaining"
  | "guest_relation_probe_forbidden"
  | "financial_capability_v3_required"
  | "financial_capability_v4_required"
  | "folio_source_not_allocatable"
  | "folio_transfer_source_mismatch"
  | "folio_source_allocation_exceeded";

export class AppError extends Error {
  readonly code: AppErrorCode;
  constructor(code: AppErrorCode, message?: string) {
    super(message ?? code);
    this.name = "AppError";
    this.code = code;
  }
}

export function isAppError(value: unknown): value is AppError {
  return value instanceof AppError;
}

const tr: Record<AppErrorCode, string> = {
  permission_denied: "Bu işlem için yetkiniz yok.",
  role_not_allowed: "Bu işlem için rol yetkiniz yeterli değil.",
  rpc_role_forbidden: "Bu işlem rolünüz için yetkili değil.",
  direct_update_forbidden: "Bu alanlar doğrudan değiştirilemez. İlgili işlemi kullanın.",
  room_field_update_forbidden: "Oda bilgileri doğrudan değiştirilemez. Oda durumu işlemini kullanın.",
  membership_hierarchy_violation: "Bu üye rolü işlemi yetki sıranıza uygun değil.",
  last_owner_required: "Otelde en az bir sahip kalmalı; bu işlem yapılamaz.",
  owner_transfer_required: "Sahiplik yalnızca sahip devri işlemiyle değiştirilebilir.",
  reservation_not_pristine: "Bu rezervasyon kalıcı olarak silinemez. İptal işlemini kullanın.",
  reservation_has_financial_history: "Bu rezervasyonun finansal geçmişi var; kalıcı olarak silinemez. İptal işlemini kullanın.",
  reservation_has_stay_history: "Bu rezervasyon konaklama geçmişine sahip; kalıcı olarak silinemez. İptal işlemini kullanın.",
  reservation_has_pos_history: "Bu rezervasyon POS veya finansal geçmiş içerdiği için kalıcı olarak silinemez.",
  reservation_has_statutory_history: "Bu rezervasyon yasal kayıt içerdiği için kalıcı olarak silinemez.",
  cancellation_reason_required: "İptal nedeni seçilmesi gerekiyor.",
  invalid_status_transition: "Bu durum değişikliği geçerli değil.",
  invalid_delete_confirmation: "Silme onayı hatalı. İstenen metni tam olarak yazın.",
  checkout_balance_due: "Açık bakiye nedeniyle çıkış yapılamıyor. Önce tahsilat yapın.",
  checkout_override_forbidden: "Açık bakiyeli çıkış için yönetici veya muhasebe yetkisi gerekir.",
  checkout_override_reason_required: "Açık bakiyeli çıkış için bir gerekçe girin.",
  migration_unavailable: "Bu özellik için gerekli veritabanı güncellemesi henüz uygulanmamış.",
  capability_version_too_old: "Bu özellik için gerekli veritabanı sürümü güncel değil.",
  capability_unavailable: "Bu özellik için gerekli veritabanı yeteneği kullanılamıyor.",
  profile_persistence_unavailable: "Görünüm profilleri için gerekli veritabanı güncellemesi uygulanmamış; profil kaydedilemedi.",
  reservation_create_forbidden: "Rezervasyon oluşturma yetkiniz yok. Bu işlem için resepsiyon yetkisi gerekir.",
  reservation_direct_insert_forbidden: "Rezervasyonlar doğrudan oluşturulamaz. Yeni rezervasyon işlemini kullanın.",
  checkout_must_use_checkout_rpc: "Çıkış işlemi yalnızca güvenli check-out akışı üzerinden yapılabilir.",
  folio_direct_insert_forbidden: "Folyo hareketleri doğrudan eklenemez.",
  invoice_draft_forbidden: "Bu fatura işlemi için yetkiniz yok.",
  invoice_item_forbidden: "Fatura kalemlerini değiştirme yetkiniz yok.",
  invoice_payload_invalid: "Fatura kalemleri geçersiz. Tutar, adet ve kalem türlerini kontrol edip tekrar deneyin.",
  invoice_reservation_invalid: "Fatura için seçilen rezervasyon bu otele ait değil veya bulunamadı.",
  batch_housekeeping_failed: "Toplu oda durumu güncellemesi tamamlanamadı; hiçbir oda değiştirilmedi.",
  migration_prerequisite_missing: "Bu veritabanı güncellemesi için önce gerekli temel güncellemeler uygulanmalı.",
  capability_version_regression: "Veritabanı güvenlik sürümü beklenenden eski. En güncel migration dosyalarını uygulayın.",
  folio_rpc_required: "Folyo hareketleri yalnızca güvenli folyo işlemi üzerinden eklenebilir.",
  folio_locked: "Bu folyo kilitli. Yeni hareket eklemeden önce yetkili bir kullanıcı kilidi açmalıdır.",
  folio_idempotency_key_required: "Folyo işlemi için bir işlem anahtarı gerekiyor.",
  folio_idempotency_conflict: "Bu folyo işlemi daha önce farklı bir içerikle kaydedilmiş.",
  folio_source_invalid: "Folyo hareketi için verilen bilgiler geçersiz.",
  invoice_issue_rpc_required: "Fatura yalnızca Faturayı Kes işlemiyle kesinleştirilebilir.",
  credit_note_rpc_required: "İade faturası yalnızca güvenli iade işlemiyle oluşturulabilir.",
  invoice_fiscal_field_forbidden: "Faturanın mali alanları doğrudan değiştirilemez. İlgili fatura işlemini kullanın.",
  payment_rpc_required: "Ödemeler doğrudan kaydedilemez. Ödeme alma işlemini kullanın.",
  capability_version_downgrade: "Daha yeni bir veritabanı yetenek sürümü eski bir sürümle değiştirilemez.",
  financial_transaction_forbidden: "Bu mali işlem için yetkiniz yok.",
  folio_target_guest_invalid: "Seçilen misafir bu rezervasyona ait değil. Yalnızca rezervasyondaki misafirler hedeflenebilir.",
  folio_correction_reason_required: "Folyo düzeltmesi için geçerli bir gerekçe girmelisiniz.",
  pos_idempotency_key_required: "POS satışı için sabit bir işlem anahtarı gerekiyor.",
  pos_idempotency_key_mismatch: "externalRef ve Idempotency-Key farklı. Aynı işlem için tek bir sabit anahtar gönderin.",
  pos_item_invalid: "POS satır kalemi geçersiz. Ürün bilgisini kontrol edin.",
  pos_quantity_invalid: "POS miktarı geçersiz. Miktar sıfırdan büyük olmalıdır.",
  folio_transfer_invalid: "Folyo aktarımı için verilen bilgiler geçersiz.",
  folio_transfer_same_target: "Aktarımın kaynağı ile hedefi aynı olamaz. Farklı bir pencere veya misafir seçin.",
  folio_transfer_exceeds_remaining: "Aktarım tutarı, kaynak kalemin aktarılabilir kalan tutarını aşıyor.",
  folio_correction_exceeds_remaining: "Düzeltme tutarı, kaynak kalemin düzeltilebilir kalan tutarını aşıyor.",
  guest_relation_probe_forbidden: "Bu iç işlem doğrudan çağrılamaz.",
  financial_capability_v3_required: "Bu mali işlem için gerekli veritabanı güvenlik güncellemesi (v3) henüz uygulanmamış.",
  financial_capability_v4_required: "Bu mali işlem için gerekli veritabanı güvenlik güncellemesi (v4) henüz uygulanmamış.",
  folio_source_not_allocatable: "Bu folyo kalemi düzeltme veya aktarım için uygun değil. Yalnızca gerçek bir harcama kalemi kaynak olabilir.",
  folio_transfer_source_mismatch: "Aktarım kaynağı, orijinal harcama kaleminin penceresi veya misafiri ile eşleşmiyor.",
  folio_source_allocation_exceeded: "Bu işlem, kaynak harcama kaleminin kalan tahsis edilebilir tutarını aşıyor.",
};

const de: Record<AppErrorCode, string> = {
  permission_denied: "Sie haben keine Berechtigung für diese Aktion.",
  role_not_allowed: "Ihre Rolle ist für diese Aktion nicht ausreichend berechtigt.",
  rpc_role_forbidden: "Diese Aktion ist für Ihre Rolle nicht freigegeben.",
  direct_update_forbidden: "Diese Felder können nicht direkt geändert werden. Verwenden Sie die vorgesehene Aktion.",
  room_field_update_forbidden: "Zimmerdaten können nicht direkt geändert werden. Verwenden Sie die Zimmerstatus-Aktion.",
  membership_hierarchy_violation: "Diese Rollenänderung ist in Ihrer Berechtigungsstufe nicht zulässig.",
  last_owner_required: "Mindestens ein Eigentümer muss dem Hotel zugeordnet bleiben.",
  owner_transfer_required: "Die Eigentümerschaft kann nur über die Eigentumsübertragung geändert werden.",
  reservation_not_pristine: "Diese Reservierung kann nicht endgültig gelöscht werden. Verwenden Sie Stornieren.",
  reservation_has_financial_history: "Diese Reservierung hat Finanzhistorie und kann nicht endgültig gelöscht werden. Verwenden Sie Stornieren.",
  reservation_has_stay_history: "Diese Reservierung hat Aufenthaltshistorie und kann nicht endgültig gelöscht werden. Verwenden Sie Stornieren.",
  reservation_has_pos_history: "Diese Reservierung enthält POS- oder Finanzhistorie und kann nicht endgültig gelöscht werden.",
  reservation_has_statutory_history: "Diese Reservierung enthält gesetzliche Meldedaten und kann nicht endgültig gelöscht werden.",
  cancellation_reason_required: "Bitte wählen Sie einen Stornierungsgrund.",
  invalid_status_transition: "Dieser Statuswechsel ist nicht zulässig.",
  invalid_delete_confirmation: "Die Löschbestätigung ist falsch. Geben Sie den geforderten Text exakt ein.",
  checkout_balance_due: "Check-out ist wegen eines offenen Saldos nicht möglich. Buchen Sie zuerst die Zahlung.",
  checkout_override_forbidden: "Check-out mit offenem Saldo erfordert Manager- oder Buchhaltungsberechtigung.",
  checkout_override_reason_required: "Für den Check-out mit offenem Saldo ist eine Begründung erforderlich.",
  migration_unavailable: "Das erforderliche Datenbank-Update für diese Funktion wurde noch nicht angewendet.",
  capability_version_too_old: "Die Datenbankversion für diese Funktion ist nicht aktuell genug.",
  capability_unavailable: "Die erforderliche Datenbankfunktion ist derzeit nicht verfügbar.",
  profile_persistence_unavailable: "Das Datenbank-Update für Ansichtsprofile fehlt; das Profil konnte nicht gespeichert werden.",
  reservation_create_forbidden: "Sie dürfen keine Reservierungen anlegen. Dafür ist eine Front-Office-Berechtigung erforderlich.",
  reservation_direct_insert_forbidden: "Reservierungen dürfen nicht direkt angelegt werden. Verwenden Sie Neue Reservierung.",
  checkout_must_use_checkout_rpc: "Der Check-out darf nur über den sicheren Check-out-Ablauf erfolgen.",
  folio_direct_insert_forbidden: "Foliobuchungen dürfen nicht direkt angelegt werden.",
  invoice_draft_forbidden: "Sie haben keine Berechtigung für diese Rechnungsaktion.",
  invoice_item_forbidden: "Sie haben keine Berechtigung, Rechnungspositionen zu ändern.",
  invoice_payload_invalid: "Die Rechnungspositionen sind ungültig. Prüfen Sie Betrag, Menge und Positionsart.",
  invoice_reservation_invalid: "Die ausgewählte Reservierung gehört nicht zu diesem Hotel oder wurde nicht gefunden.",
  batch_housekeeping_failed: "Die Sammeländerung des Zimmerstatus ist fehlgeschlagen; es wurde kein Zimmer geändert.",
  migration_prerequisite_missing: "Für dieses Datenbank-Update müssen zuerst die erforderlichen Basis-Migrationen angewendet werden.",
  capability_version_regression: "Die Datenbank-Sicherheitsversion ist älter als erwartet. Wenden Sie die neuesten Migrationen an.",
  folio_rpc_required: "Foliobuchungen dürfen nur über den sicheren Folio-Ablauf angelegt werden.",
  folio_locked: "Dieses Folio ist gesperrt. Ein berechtigter Benutzer muss es vor einer neuen Buchung entsperren.",
  folio_idempotency_key_required: "Für diese Foliobuchung ist ein Transaktionsschlüssel erforderlich.",
  folio_idempotency_conflict: "Diese Foliobuchung wurde bereits mit abweichendem Inhalt gespeichert.",
  folio_source_invalid: "Die Angaben zur Foliobuchung sind ungültig.",
  invoice_issue_rpc_required: "Eine Rechnung kann nur über Rechnung ausstellen finalisiert werden.",
  credit_note_rpc_required: "Eine Gutschrift kann nur über den sicheren Gutschrift-Ablauf erstellt werden.",
  invoice_fiscal_field_forbidden: "Steuerrelevante Rechnungsfelder können nicht direkt geändert werden. Verwenden Sie die vorgesehene Rechnungsaktion.",
  payment_rpc_required: "Zahlungen dürfen nicht direkt gespeichert werden. Verwenden Sie Zahlung erfassen.",
  capability_version_downgrade: "Eine neuere Datenbank-Funktionsversion kann nicht durch eine ältere ersetzt werden.",
  financial_transaction_forbidden: "Sie haben keine Berechtigung für diese Finanztransaktion.",
  folio_target_guest_invalid: "Der ausgewählte Gast gehört nicht zu dieser Reservierung. Es können nur Gäste dieser Reservierung verwendet werden.",
  folio_correction_reason_required: "Für die Foliokorrektur ist eine gültige Begründung erforderlich.",
  pos_idempotency_key_required: "Für den POS-Verkauf ist ein stabiler Transaktionsschlüssel erforderlich.",
  pos_idempotency_key_mismatch: "externalRef und Idempotency-Key stimmen nicht überein. Verwenden Sie für dieselbe Transaktion denselben Schlüssel.",
  pos_item_invalid: "Die POS-Position ist ungültig. Prüfen Sie die Produktdaten.",
  pos_quantity_invalid: "Die POS-Menge ist ungültig. Die Menge muss größer als null sein.",
  folio_transfer_invalid: "Die Angaben für den Foliotransfer sind ungültig.",
  folio_transfer_same_target: "Quelle und Ziel des Transfers dürfen nicht identisch sein. Wählen Sie ein anderes Fenster oder einen anderen Gast.",
  folio_transfer_exceeds_remaining: "Der Transferbetrag übersteigt den noch übertragbaren Betrag der Quellposition.",
  folio_correction_exceeds_remaining: "Der Korrekturbetrag übersteigt den noch korrigierbaren Betrag der Quellposition.",
  guest_relation_probe_forbidden: "Diese interne Funktion kann nicht direkt aufgerufen werden.",
  financial_capability_v3_required: "Das erforderliche Datenbank-Sicherheitsupdate (v3) für diese Finanzaktion wurde noch nicht angewendet.",
  financial_capability_v4_required: "Das erforderliche Datenbank-Sicherheitsupdate (v4) für diese Finanzaktion wurde noch nicht angewendet.",
  folio_source_not_allocatable: "Diese Folioposition kann nicht als Quelle für Korrektur oder Transfer verwendet werden. Nur echte Belastungen sind zulässig.",
  folio_transfer_source_mismatch: "Die Transferquelle stimmt nicht mit Fenster oder Gast der ursprünglichen Belastung überein.",
  folio_source_allocation_exceeded: "Die Aktion übersteigt den verbleibenden zuordenbaren Betrag der Quellbelastung.",
};

const en: Record<AppErrorCode, string> = {
  permission_denied: "You do not have permission for this action.",
  role_not_allowed: "Your role does not have sufficient permission for this action.",
  rpc_role_forbidden: "This action is not allowed for your role.",
  direct_update_forbidden: "These fields cannot be changed directly. Use the designated action.",
  room_field_update_forbidden: "Room data cannot be changed directly. Use the room-status action.",
  membership_hierarchy_violation: "This member-role change is not allowed at your permission level.",
  last_owner_required: "At least one owner must remain assigned to the hotel.",
  owner_transfer_required: "Ownership can only be changed through the ownership-transfer action.",
  reservation_not_pristine: "This reservation cannot be permanently deleted. Use Cancel instead.",
  reservation_has_financial_history: "This reservation has financial history and cannot be permanently deleted. Use Cancel instead.",
  reservation_has_stay_history: "This reservation has stay history and cannot be permanently deleted. Use Cancel instead.",
  reservation_has_pos_history: "This reservation contains POS or financial history and cannot be permanently deleted.",
  reservation_has_statutory_history: "This reservation contains statutory registration records and cannot be permanently deleted.",
  cancellation_reason_required: "Please select a cancellation reason.",
  invalid_status_transition: "This status change is not allowed.",
  invalid_delete_confirmation: "The delete confirmation is incorrect. Enter the requested text exactly.",
  checkout_balance_due: "Check-out is blocked by an outstanding balance. Record payment first.",
  checkout_override_forbidden: "Checking out with an outstanding balance requires manager or accounting permission.",
  checkout_override_reason_required: "A reason is required to check out with an outstanding balance.",
  migration_unavailable: "The database update required for this feature has not been applied yet.",
  capability_version_too_old: "The database version required for this feature is not current enough.",
  capability_unavailable: "The database capability required for this feature is unavailable.",
  profile_persistence_unavailable: "The database update for view profiles has not been applied; the profile could not be saved.",
  reservation_create_forbidden: "You cannot create reservations. Front-office permission is required.",
  reservation_direct_insert_forbidden: "Reservations cannot be created directly. Use New Reservation.",
  checkout_must_use_checkout_rpc: "Check-out must use the secure check-out workflow.",
  folio_direct_insert_forbidden: "Folio entries cannot be added directly.",
  invoice_draft_forbidden: "You do not have permission for this invoice action.",
  invoice_item_forbidden: "You do not have permission to change invoice items.",
  invoice_payload_invalid: "The invoice items are invalid. Check amounts, quantities and item types, then try again.",
  invoice_reservation_invalid: "The selected reservation does not belong to this hotel or could not be found.",
  batch_housekeeping_failed: "The bulk room-status update failed; no rooms were changed.",
  migration_prerequisite_missing: "Required base migrations must be applied before this database update.",
  capability_version_regression: "The database security version is older than expected. Apply the latest migrations.",
  folio_rpc_required: "Folio entries can only be added through the secure folio workflow.",
  folio_locked: "This folio is locked. An authorized user must unlock it before a new entry can be posted.",
  folio_idempotency_key_required: "A transaction key is required for this folio operation.",
  folio_idempotency_conflict: "This folio operation was already recorded with different content.",
  folio_source_invalid: "The folio-entry details are invalid.",
  invoice_issue_rpc_required: "An invoice can only be finalized through Issue Invoice.",
  credit_note_rpc_required: "A credit note can only be created through the secure credit-note workflow.",
  invoice_fiscal_field_forbidden: "Fiscal invoice fields cannot be changed directly. Use the designated invoice action.",
  payment_rpc_required: "Payments cannot be recorded directly. Use Record Payment.",
  capability_version_downgrade: "A newer database capability version cannot be replaced by an older version.",
  financial_transaction_forbidden: "You do not have permission for this financial transaction.",
  folio_target_guest_invalid: "The selected guest does not belong to this reservation. Only reservation guests can be targeted.",
  folio_correction_reason_required: "A valid reason is required for a folio correction.",
  pos_idempotency_key_required: "A stable transaction key is required for the POS sale.",
  pos_idempotency_key_mismatch: "externalRef and Idempotency-Key do not match. Use one stable key for the same transaction.",
  pos_item_invalid: "The POS line item is invalid. Check the product details.",
  pos_quantity_invalid: "The POS quantity is invalid. Quantity must be greater than zero.",
  folio_transfer_invalid: "The folio-transfer details are invalid.",
  folio_transfer_same_target: "Transfer source and destination cannot be the same. Choose a different window or guest.",
  folio_transfer_exceeds_remaining: "The transfer amount exceeds the remaining transferable amount of the source entry.",
  folio_correction_exceeds_remaining: "The correction amount exceeds the remaining correctable amount of the source entry.",
  guest_relation_probe_forbidden: "This internal operation cannot be called directly.",
  financial_capability_v3_required: "The database security update (v3) required for this financial action has not been applied yet.",
  financial_capability_v4_required: "The database security update (v4) required for this financial action has not been applied yet.",
  folio_source_not_allocatable: "This folio entry cannot be used as a correction or transfer source. Only genuine charge entries are eligible.",
  folio_transfer_source_mismatch: "The transfer source does not match the window or guest of the original charge.",
  folio_source_allocation_exceeded: "This operation exceeds the source charge's remaining allocatable amount.",
};

const es: Record<AppErrorCode, string> = {
  permission_denied: "You do not have permission for this action.",
  role_not_allowed: "Your role does not have sufficient permission for this action.",
  rpc_role_forbidden: "This action is not allowed for your role.",
  direct_update_forbidden: "These fields cannot be changed directly. Use the designated action.",
  room_field_update_forbidden: "Room data cannot be changed directly. Use the room-status action.",
  membership_hierarchy_violation: "This member-role change is not allowed at your permission level.",
  last_owner_required: "At least one owner must remain assigned to the hotel.",
  owner_transfer_required: "Ownership can only be changed through the ownership-transfer action.",
  reservation_not_pristine: "This reservation cannot be permanently deleted. Use Cancel instead.",
  reservation_has_financial_history: "This reservation has financial history and cannot be permanently deleted. Use Cancel instead.",
  reservation_has_stay_history: "This reservation has stay history and cannot be permanently deleted. Use Cancel instead.",
  reservation_has_pos_history: "This reservation contains POS or financial history and cannot be permanently deleted.",
  reservation_has_statutory_history: "This reservation contains statutory registration records and cannot be permanently deleted.",
  cancellation_reason_required: "Please select a cancellation reason.",
  invalid_status_transition: "This status change is not allowed.",
  invalid_delete_confirmation: "The delete confirmation is incorrect. Enter the requested text exactly.",
  checkout_balance_due: "Check-out is blocked by an outstanding balance. Record payment first.",
  checkout_override_forbidden: "Checking out with an outstanding balance requires manager or accounting permission.",
  checkout_override_reason_required: "A reason is required to check out with an outstanding balance.",
  migration_unavailable: "The database update required for this feature has not been applied yet.",
  capability_version_too_old: "The database version required for this feature is not current enough.",
  capability_unavailable: "The database capability required for this feature is unavailable.",
  profile_persistence_unavailable: "The database update for view profiles has not been applied; the profile could not be saved.",
  reservation_create_forbidden: "You cannot create reservations. Front-office permission is required.",
  reservation_direct_insert_forbidden: "Reservations cannot be created directly. Use New Reservation.",
  checkout_must_use_checkout_rpc: "Check-out must use the secure check-out workflow.",
  folio_direct_insert_forbidden: "Folio entries cannot be added directly.",
  invoice_draft_forbidden: "You do not have permission for this invoice action.",
  invoice_item_forbidden: "You do not have permission to change invoice items.",
  invoice_payload_invalid: "The invoice items are invalid. Check amounts, quantities and item types, then try again.",
  invoice_reservation_invalid: "The selected reservation does not belong to this hotel or could not be found.",
  batch_housekeeping_failed: "The bulk room-status update failed; no rooms were changed.",
  migration_prerequisite_missing: "Required base migrations must be applied before this database update.",
  capability_version_regression: "The database security version is older than expected. Apply the latest migrations.",
  folio_rpc_required: "Folio entries can only be added through the secure folio workflow.",
  folio_locked: "This folio is locked. An authorized user must unlock it before a new entry can be posted.",
  folio_idempotency_key_required: "A transaction key is required for this folio operation.",
  folio_idempotency_conflict: "This folio operation was already recorded with different content.",
  folio_source_invalid: "The folio-entry details are invalid.",
  invoice_issue_rpc_required: "An invoice can only be finalized through Issue Invoice.",
  credit_note_rpc_required: "A credit note can only be created through the secure credit-note workflow.",
  invoice_fiscal_field_forbidden: "Fiscal invoice fields cannot be changed directly. Use the designated invoice action.",
  payment_rpc_required: "Payments cannot be recorded directly. Use Record Payment.",
  capability_version_downgrade: "A newer database capability version cannot be replaced by an older version.",
  financial_transaction_forbidden: "You do not have permission for this financial transaction.",
  folio_target_guest_invalid: "The selected guest does not belong to this reservation. Only reservation guests can be targeted.",
  folio_correction_reason_required: "A valid reason is required for a folio correction.",
  pos_idempotency_key_required: "A stable transaction key is required for the POS sale.",
  pos_idempotency_key_mismatch: "externalRef and Idempotency-Key do not match. Use one stable key for the same transaction.",
  pos_item_invalid: "The POS line item is invalid. Check the product details.",
  pos_quantity_invalid: "The POS quantity is invalid. Quantity must be greater than zero.",
  folio_transfer_invalid: "The folio-transfer details are invalid.",
  folio_transfer_same_target: "Transfer source and destination cannot be the same. Choose a different window or guest.",
  folio_transfer_exceeds_remaining: "The transfer amount exceeds the remaining transferable amount of the source entry.",
  folio_correction_exceeds_remaining: "The correction amount exceeds the remaining correctable amount of the source entry.",
  guest_relation_probe_forbidden: "This internal operation cannot be called directly.",
  financial_capability_v3_required: "The database security update (v3) required for this financial action has not been applied yet.",
  financial_capability_v4_required: "The database security update (v4) required for this financial action has not been applied yet.",
  folio_source_not_allocatable: "This folio entry cannot be used as a correction or transfer source. Only genuine charge entries are eligible.",
  folio_transfer_source_mismatch: "The transfer source does not match the window or guest of the original charge.",
  folio_source_allocation_exceeded: "This operation exceeds the source charge's remaining allocatable amount.",
};

export const APP_ERROR_MESSAGES_BY_LOCALE: Record<SupportedLocale, Record<AppErrorCode, string>> = { de, tr, en, es };
/** Backward-compatible Turkish dictionary for older callers/tests. */
export const APP_ERROR_MESSAGES = tr;

const FALLBACK_MESSAGES: Record<SupportedLocale, string> = {
  de: "Die Aktion konnte nicht abgeschlossen werden. Bitte versuchen Sie es erneut.",
  tr: "İşlem tamamlanamadı. Tekrar deneyin.",
  en: "The action could not be completed. Please try again.", es: "The action could not be completed. Please try again." ,
, es: "The action could not be completed. Please try again." };

export function appErrorMessage(code: AppErrorCode, locale: SupportedLocale = "tr"): string {
  return APP_ERROR_MESSAGES_BY_LOCALE[locale][code] ?? FALLBACK_MESSAGES[locale];
}

export function toSafeErrorMessage(error: unknown, locale: SupportedLocale = "tr"): string {
  if (isAppError(error)) return appErrorMessage(error.code, locale);
  const raw = error instanceof Error ? error.message : "";
  const markers: [RegExp, AppErrorCode][] = [
    [/pms_cancel_reason_required|PT424/i, "cancellation_reason_required"],
    [/checkout_override_reason_required/i, "checkout_override_reason_required"],
    [/checkout_override_forbidden/i, "checkout_override_forbidden"],
    [/checkout_balance_due|pms_checkout_balance/i, "checkout_balance_due"],
    [/invalid_delete_confirmation/i, "invalid_delete_confirmation"],
    [/reservation_has_pos_history/i, "reservation_has_pos_history"],
    [/reservation_has_statutory_history/i, "reservation_has_statutory_history"],
    [/reservation_has_financial_history/i, "reservation_has_financial_history"],
    [/reservation_has_stay_history/i, "reservation_has_stay_history"],
    [/reservation_not_pristine/i, "reservation_not_pristine"],
    [/room_field_update_forbidden/i, "room_field_update_forbidden"],
    [/reservation_direct_insert_forbidden/i, "reservation_direct_insert_forbidden"],
    [/reservation_create_forbidden/i, "reservation_create_forbidden"],
    [/checkout_must_use_checkout_rpc/i, "checkout_must_use_checkout_rpc"],
    [/folio_direct_insert_forbidden/i, "folio_direct_insert_forbidden"],
    [/invoice_draft_forbidden/i, "invoice_draft_forbidden"],
    [/invoice_item_forbidden/i, "invoice_item_forbidden"],
    [/invoice_payload_invalid/i, "invoice_payload_invalid"],
    [/invoice_reservation_invalid/i, "invoice_reservation_invalid"],
    [/batch_housekeeping_failed/i, "batch_housekeeping_failed"],
    [/migration_prerequisite_missing/i, "migration_prerequisite_missing"],
    [/capability_version_downgrade/i, "capability_version_downgrade"],
    [/capability_version_regression/i, "capability_version_regression"],
    [/pos_idempotency_key_required/i, "pos_idempotency_key_required"],
    [/pos_idempotency_key_mismatch/i, "pos_idempotency_key_mismatch"],
    [/pos_quantity_invalid/i, "pos_quantity_invalid"],
    [/pos_item_invalid/i, "pos_item_invalid"],
    [/folio_source_not_allocatable/i, "folio_source_not_allocatable"],
    [/folio_transfer_source_mismatch/i, "folio_transfer_source_mismatch"],
    [/folio_source_allocation_exceeded/i, "folio_source_allocation_exceeded"],
    [/folio_transfer_same_target/i, "folio_transfer_same_target"],
    [/folio_transfer_exceeds_remaining/i, "folio_transfer_exceeds_remaining"],
    [/folio_transfer_invalid/i, "folio_transfer_invalid"],
    [/folio_correction_exceeds_remaining/i, "folio_correction_exceeds_remaining"],
    [/folio_idempotency_key_required/i, "folio_idempotency_key_required"],
    [/folio_idempotency_conflict/i, "folio_idempotency_conflict"],
    [/folio_target_guest_invalid/i, "folio_target_guest_invalid"],
    [/folio_correction_reason_required/i, "folio_correction_reason_required"],
    [/folio_source_invalid/i, "folio_source_invalid"],
    [/permission denied for function pms_guest_in_reservation|guest_relation_probe_forbidden/i, "guest_relation_probe_forbidden"],
    [/financial_capability_v4_required/i, "financial_capability_v4_required"],
    [/financial_capability_v3_required/i, "financial_capability_v3_required"],
    [/folio_rpc_required/i, "folio_rpc_required"],
    [/folio_locked/i, "folio_locked"],
    [/invoice_issue_rpc_required/i, "invoice_issue_rpc_required"],
    [/credit_note_rpc_required/i, "credit_note_rpc_required"],
    [/invoice_fiscal_field_forbidden/i, "invoice_fiscal_field_forbidden"],
    [/payment_rpc_required/i, "payment_rpc_required"],
    [/financial_transaction_forbidden/i, "financial_transaction_forbidden"],
    [/direct_update_forbidden/i, "direct_update_forbidden"],
    [/membership_hierarchy_violation/i, "membership_hierarchy_violation"],
    [/last_owner_required/i, "last_owner_required"],
    [/owner_transfer_required/i, "owner_transfer_required"],
    [/rpc_role_forbidden/i, "rpc_role_forbidden"],
    [/role_not_allowed/i, "role_not_allowed"],
    [/permission_denied|42501/i, "permission_denied"],
    [/migration_unavailable|does not exist|undefined function|could not find the function|schema cache|PGRST202|42883/i, "migration_unavailable"],
  ];
  for (const [pattern, code] of markers) {
    if (pattern.test(raw)) return appErrorMessage(code, locale);
  }
  return FALLBACK_MESSAGES[locale];
}
