// Typed application errors for the front-office authorization + safety flows.
//
// These NEVER carry raw Postgres/Supabase text, SQL function signatures or
// stack traces to the user — each code maps to a Turkish message that tells the
// operator what they can do next. Server code throws `AppError(code)`; the UI
// resolves the message with `appErrorMessage(code)`.

export type AppErrorCode =
  | "permission_denied"
  | "role_not_allowed"
  | "reservation_not_pristine"
  | "reservation_has_financial_history"
  | "reservation_has_stay_history"
  | "cancellation_reason_required"
  | "invalid_status_transition"
  | "checkout_balance_due"
  | "checkout_override_forbidden"
  | "checkout_override_reason_required"
  | "migration_unavailable"
  | "profile_persistence_unavailable";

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
  reservation_not_pristine: "Bu rezervasyon kalıcı olarak silinemez. İptal işlemini kullanın.",
  reservation_has_financial_history:
    "Bu rezervasyonun finansal geçmişi var; kalıcı olarak silinemez. İptal işlemini kullanın.",
  reservation_has_stay_history:
    "Bu rezervasyon konaklama geçmişine sahip; kalıcı olarak silinemez. İptal işlemini kullanın.",
  cancellation_reason_required: "İptal nedeni seçilmesi gerekiyor.",
  invalid_status_transition: "Bu durum değişikliği geçerli değil.",
  checkout_balance_due: "Açık bakiye nedeniyle çıkış yapılamıyor. Önce tahsilat yapın.",
  checkout_override_forbidden:
    "Açık bakiyeli çıkış için yönetici veya muhasebe yetkisi gerekir.",
  checkout_override_reason_required: "Açık bakiyeli çıkış için bir gerekçe girin.",
  migration_unavailable: "Bu özellik için veritabanı güncellemesi henüz uygulanmamış.",
  profile_persistence_unavailable:
    "Görünüm profilleri için veritabanı güncellemesi henüz uygulanmamış; profil kaydedilemedi.",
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
    [/reservation_has_financial_history/i, "reservation_has_financial_history"],
    [/reservation_has_stay_history/i, "reservation_has_stay_history"],
    [/reservation_not_pristine/i, "reservation_not_pristine"],
    [/permission_denied|42501/i, "permission_denied"],
    [/role_not_allowed/i, "role_not_allowed"],
    [/migration_unavailable|does not exist|undefined function|could not find the function|schema cache|PGRST202|42883/i, "migration_unavailable"],
  ];
  for (const [pattern, code] of markers) {
    if (pattern.test(raw)) return appErrorMessage(code);
  }
  return "İşlem tamamlanamadı. Tekrar deneyin.";
}
