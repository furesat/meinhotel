// Typed application errors for the front-office authorization + safety flows.
//
// These NEVER carry raw Postgres/Supabase text, SQL function signatures or
// stack traces to the user — each code maps to a Turkish message that tells the
// operator what they can do next. Server code throws `AppError(code)`; the UI
// resolves the message with `appErrorMessage(code)`.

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

/** Operator-facing Turkish messages. Say what the user can do next. */
export const APP_ERROR_MESSAGES: Record<AppErrorCode, string> = {
  permission_denied: "Bu işlem için yetkiniz yok.",
  role_not_allowed: "Bu işlem için rol yetkiniz yeterli değil.",
  rpc_role_forbidden: "Bu işlem rolünüz için yetkili değil.",
  direct_update_forbidden: "Bu alanlar doğrudan değiştirilemez. İlgili işlemi kullanın.",
  room_field_update_forbidden: "Oda bilgileri doğrudan değiştirilemez. Oda durumu işlemini kullanın.",
  membership_hierarchy_violation: "Bu üye rolü işlemi yetki sıranıza uygun değil.",
  last_owner_required: "Otelde en az bir sahip kalmalı; bu işlem yapılamaz.",
  owner_transfer_required: "Sahiplik yalnızca sahip devri işlemiyle değiştirilebilir.",
  reservation_not_pristine: "Bu rezervasyon kalıcı olarak silinemez. İptal işlemini kullanın.",
  reservation_has_financial_history:
    "Bu rezervasyonun finansal geçmişi var; kalıcı olarak silinemez. İptal işlemini kullanın.",
  reservation_has_stay_history:
    "Bu rezervasyon konaklama geçmişine sahip; kalıcı olarak silinemez. İptal işlemini kullanın.",
  reservation_has_pos_history:
    "Bu rezervasyon POS veya finansal geçmiş içerdiği için kalıcı olarak silinemez.",
  reservation_has_statutory_history:
    "Bu rezervasyon yasal kayıt (kayıt formu) içerdiği için kalıcı olarak silinemez.",
  cancellation_reason_required: "İptal nedeni seçilmesi gerekiyor.",
  invalid_status_transition: "Bu durum değişikliği geçerli değil.",
  invalid_delete_confirmation: "Silme onayı hatalı. İstenen metni tam olarak yazın.",
  checkout_balance_due: "Açık bakiye nedeniyle çıkış yapılamıyor. Önce tahsilat yapın.",
  checkout_override_forbidden:
    "Açık bakiyeli çıkış için yönetici veya muhasebe yetkisi gerekir.",
  checkout_override_reason_required: "Açık bakiyeli çıkış için bir gerekçe girin.",
  migration_unavailable: "Bu özellik için gerekli veritabanı güvenlik güncellemesi henüz uygulanmamış.",
  capability_version_too_old:
    "Bu özellik için gerekli veritabanı güvenlik güncellemesi henüz uygulanmamış.",
  capability_unavailable:
    "Bu özellik için gerekli veritabanı güvenlik güncellemesi henüz uygulanmamış.",
  profile_persistence_unavailable:
    "Görünüm profilleri için veritabanı güncellemesi henüz uygulanmamış; profil kaydedilemedi.",
  reservation_create_forbidden:
    "Rezervasyon oluşturma yetkiniz yok. Bu işlem için resepsiyon yetkisi gerekir.",
  reservation_direct_insert_forbidden:
    "Rezervasyonlar doğrudan oluşturulamaz. Yeni rezervasyon işlemini kullanın.",
  checkout_must_use_checkout_rpc:
    "Çıkış işlemi yalnızca güvenli check-out akışı üzerinden yapılabilir.",
  folio_direct_insert_forbidden: "Folyo hareketleri doğrudan eklenemez.",
  invoice_draft_forbidden: "Bu fatura işlemi için yetkiniz yok.",
  invoice_item_forbidden: "Fatura kalemleri için değişiklik yetkiniz yok.",
  invoice_payload_invalid:
    "Fatura kalemleri geçersiz. Tutar, adet ve kalem türlerini kontrol edip tekrar deneyin.",
  invoice_reservation_invalid:
    "Fatura için seçilen rezervasyon bu otele ait değil veya bulunamadı.",
  batch_housekeeping_failed:
    "Toplu oda durumu güncellemesi tamamlanamadı; hiçbir oda değiştirilmedi.",
  migration_prerequisite_missing:
    "Bu veritabanı güncellemesi için önce gerekli temel migration dosyaları uygulanmalı.",
  capability_version_regression:
    "Veritabanı güvenlik sürümü beklenenden eski. Lütfen en güncel migration dosyalarını uygulayın.",
  folio_rpc_required:
    "Folyo hareketleri yalnızca güvenli folyo işlemi üzerinden eklenebilir.",
  folio_locked:
    "Bu folyo kilitli. Yeni hareket eklemeden önce kilidi yetkili kullanıcı açmalıdır.",
  folio_idempotency_key_required: "Folyo işlemi için bir işlem anahtarı gerekiyor.",
  folio_idempotency_conflict: "Bu folyo işlemi zaten farklı bir içerikle kaydedilmiş.",
  folio_source_invalid: "Folyo hareketi için verilen bilgiler geçersiz.",
  invoice_issue_rpc_required:
    "Fatura yalnızca Faturayı Kes işlemiyle kesinleştirilebilir.",
  credit_note_rpc_required:
    "İade faturası yalnızca güvenli iade işlemiyle oluşturulabilir.",
  invoice_fiscal_field_forbidden:
    "Fatura mali alanları doğrudan değiştirilemez. İlgili fatura işlemini kullanın.",
  payment_rpc_required:
    "Ödemeler doğrudan kaydedilemez. Ödeme alma işlemini kullanın.",
  capability_version_downgrade:
    "Daha yeni bir veritabanı yetenek sürümü eski bir sürümle değiştirilemez.",
  financial_transaction_forbidden: "Bu mali işlem için yetkiniz yok.",
  folio_target_guest_invalid:
    "Seçilen misafir bu rezervasyona ait değil. Yalnızca rezervasyondaki misafirler hedeflenebilir.",
  folio_correction_reason_required:
    "Folyo düzeltmesi için geçerli bir gerekçe girmelisiniz.",
  pos_idempotency_key_required:
    "POS satışı için sabit bir işlem anahtarı (externalRef veya Idempotency-Key) gerekiyor.",
  pos_idempotency_key_mismatch:
    "externalRef ve Idempotency-Key farklı. Aynı işlem için tek bir sabit anahtar gönderin.",
  pos_item_invalid: "POS satır kalemi geçersiz. Ürün bilgisini kontrol edin.",
  pos_quantity_invalid: "POS miktarı geçersiz. Miktar sıfırdan büyük olmalıdır.",
  folio_transfer_invalid: "Folyo aktarımı için verilen bilgiler geçersiz.",
  folio_transfer_same_target:
    "Aktarımın kaynağı ile hedefi aynı olamaz. Farklı bir pencere veya misafir seçin.",
  folio_transfer_exceeds_remaining:
    "Aktarım tutarı, kaynak kalemin aktarılabilir kalan tutarını aşıyor.",
  folio_correction_exceeds_remaining:
    "Düzeltme tutarı, kaynak kalemin düzeltilebilir kalan tutarını aşıyor.",
  guest_relation_probe_forbidden: "Bu iç işlem doğrudan çağrılamaz.",
  financial_capability_v3_required:
    "Bu mali işlem için gerekli veritabanı güvenlik güncellemesi (v3) henüz uygulanmamış.",
  financial_capability_v4_required:
    "Bu mali işlem için gerekli veritabanı güvenlik güncellemesi (v4) henüz uygulanmamış.",
  folio_source_not_allocatable:
    "Bu folyo kalemi düzeltme veya aktarım için uygun bir kaynak değil. Yalnızca gerçek bir harcama kalemi kaynak olabilir.",
  folio_transfer_source_mismatch:
    "Aktarım kaynağı, orijinal harcama kaleminin penceresi/misafiri ile eşleşmiyor.",
  folio_source_allocation_exceeded:
    "Bu işlem, kaynak harcama kaleminin kalan tahsis edilebilir tutarını aşıyor.",
};

export function appErrorMessage(code: AppErrorCode): string {
  return APP_ERROR_MESSAGES[code] ?? "İşlem tamamlanamadı. Tekrar deneyin.";
}

/**
 * Map a raw thrown value (AppError, database error carrying one of the SQL
 * `raise exception '<code>'` markers, or anything else) to a safe user message.
 * Postgres error text is only pattern-matched for known markers — never echoed.
 */
export function toSafeErrorMessage(error: unknown): string {
  if (isAppError(error)) return appErrorMessage(error.code);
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
    // New hardening-corrections markers — matched BEFORE the generic 42501 catch.
    [/reservation_direct_insert_forbidden/i, "reservation_direct_insert_forbidden"],
    [/reservation_create_forbidden/i, "reservation_create_forbidden"],
    [/checkout_must_use_checkout_rpc/i, "checkout_must_use_checkout_rpc"],
    [/folio_direct_insert_forbidden/i, "folio_direct_insert_forbidden"],
    [/invoice_draft_forbidden/i, "invoice_draft_forbidden"],
    [/invoice_item_forbidden/i, "invoice_item_forbidden"],
    // Atomic reservation-invoice RPC markers (before the generic catches) so a
    // raw PostgreSQL cast/constraint message is never shown to an operator.
    [/invoice_payload_invalid/i, "invoice_payload_invalid"],
    [/invoice_reservation_invalid/i, "invoice_reservation_invalid"],
    [/batch_housekeeping_failed/i, "batch_housekeeping_failed"],
    [/migration_prerequisite_missing/i, "migration_prerequisite_missing"],
    [/capability_version_downgrade/i, "capability_version_downgrade"],
    [/capability_version_regression/i, "capability_version_regression"],
    // Financial transaction boundary markers (before the generic 42501 catch).
    [/pos_idempotency_key_required/i, "pos_idempotency_key_required"],
    [/pos_idempotency_key_mismatch/i, "pos_idempotency_key_mismatch"],
    [/pos_quantity_invalid/i, "pos_quantity_invalid"],
    [/pos_item_invalid/i, "pos_item_invalid"],
    // Distinguishable source-allocation markers (before the generic source/transfer catches).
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
    // Direct probing of the internal guest-relationship helper (function-level
    // EXECUTE denial) — surfaced as a typed, non-generic message.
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
    if (pattern.test(raw)) return appErrorMessage(code);
  }
  return "İşlem tamamlanamadı. Tekrar deneyin.";
}
