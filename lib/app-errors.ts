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
  | "batch_housekeeping_failed"
  | "migration_prerequisite_missing"
  | "capability_version_regression";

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
  batch_housekeeping_failed:
    "Toplu oda durumu güncellemesi tamamlanamadı; hiçbir oda değiştirilmedi.",
  migration_prerequisite_missing:
    "Bu veritabanı güncellemesi için önce gerekli temel migration dosyaları uygulanmalı.",
  capability_version_regression:
    "Veritabanı güvenlik sürümü beklenenden eski. Lütfen en güncel migration dosyalarını uygulayın.",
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
    [/batch_housekeeping_failed/i, "batch_housekeeping_failed"],
    [/migration_prerequisite_missing/i, "migration_prerequisite_missing"],
    [/capability_version_regression/i, "capability_version_regression"],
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
