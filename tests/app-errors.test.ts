// Typed application errors: every supported locale has complete operator-facing
// messages, and raw database/Supabase text is NEVER echoed to the user.
import test from "node:test";
import assert from "node:assert/strict";
import {
  AppError,
  APP_ERROR_MESSAGES,
  APP_ERROR_MESSAGES_BY_LOCALE,
  appErrorMessage,
  isAppError,
  toSafeErrorMessage,
  type AppErrorCode,
} from "../lib/app-errors";
import { SUPPORTED_LOCALES } from "../lib/localization/registry";

const ALL_CODES = Object.keys(APP_ERROR_MESSAGES) as AppErrorCode[];

test("every application error has DE/EN/TR message parity", () => {
  assert.ok(ALL_CODES.length > 50, "expected the complete application error catalog");
  for (const locale of SUPPORTED_LOCALES) {
    assert.deepEqual(Object.keys(APP_ERROR_MESSAGES_BY_LOCALE[locale]).sort(), [...ALL_CODES].sort());
    for (const code of ALL_CODES) {
      const message = appErrorMessage(code, locale);
      assert.ok(message && message.length > 0, `${locale}.${code} needs a message`);
      assert.equal(APP_ERROR_MESSAGES_BY_LOCALE[locale][code], message);
    }
  }
});

test("AppError carries its code and resolves in the selected locale", () => {
  const error = new AppError("permission_denied");
  assert.ok(isAppError(error));
  assert.equal(error.code, "permission_denied");
  assert.equal(toSafeErrorMessage(error, "tr"), "Bu işlem için yetkiniz yok.");
  assert.equal(toSafeErrorMessage(error, "de"), "Sie haben keine Berechtigung für diese Aktion.");
  assert.equal(toSafeErrorMessage(error, "en"), "You do not have permission for this action.");
});

test("known DB markers localize WITHOUT echoing raw text", () => {
  const cases: [string, AppErrorCode][] = [
    ["ERROR: pms_cancel_reason_required (PT424)", "cancellation_reason_required"],
    ["checkout_override_reason_required", "checkout_override_reason_required"],
    ["checkout_override_forbidden", "checkout_override_forbidden"],
    ["PT443 checkout_balance_due", "checkout_balance_due"],
    ["reservation_has_financial_history", "reservation_has_financial_history"],
    ["reservation_has_stay_history", "reservation_has_stay_history"],
    ["reservation_not_pristine", "reservation_not_pristine"],
    ["permission denied for function (42501)", "permission_denied"],
    ["could not find the function public.checkout_reservation in the schema cache", "migration_unavailable"],
  ];
  for (const locale of SUPPORTED_LOCALES) {
    for (const [raw, code] of cases) {
      assert.equal(toSafeErrorMessage(new Error(raw), locale), appErrorMessage(code, locale), `${locale}: ${raw}`);
    }
  }
});

test("unknown raw errors never leak and fallback is localized", () => {
  const leaky = 'ERROR: relation "secret_table" does not exist at character 42; SELECT password FROM ...';
  for (const locale of SUPPORTED_LOCALES) {
    const safe = toSafeErrorMessage(new Error(leaky), locale);
    assert.equal(safe, appErrorMessage("migration_unavailable", locale));
    assert.ok(!safe.includes("secret_table"));
    assert.ok(!safe.includes("password"));
  }

  const unknown = new Error("kaboom at 0xDEADBEEF stack trace here");
  assert.equal(toSafeErrorMessage(unknown, "tr"), "İşlem tamamlanamadı. Tekrar deneyin.");
  assert.equal(toSafeErrorMessage(unknown, "de"), "Die Aktion konnte nicht abgeschlossen werden. Bitte versuchen Sie es erneut.");
  assert.equal(toSafeErrorMessage(unknown, "en"), "The action could not be completed. Please try again.");
});
