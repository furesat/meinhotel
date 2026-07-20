// Typed application errors: every code maps to an operator-facing Turkish
// message, and raw database/Supabase text is NEVER echoed to the user.
import test from "node:test";
import assert from "node:assert/strict";
import {
  AppError,
  APP_ERROR_MESSAGES,
  appErrorMessage,
  isAppError,
  toSafeErrorMessage,
  type AppErrorCode,
} from "../lib/app-errors";

const ALL_CODES: AppErrorCode[] = [
  "permission_denied",
  "role_not_allowed",
  "reservation_not_pristine",
  "reservation_has_financial_history",
  "reservation_has_stay_history",
  "cancellation_reason_required",
  "invalid_status_transition",
  "checkout_balance_due",
  "checkout_override_forbidden",
  "checkout_override_reason_required",
  "migration_unavailable",
  "profile_persistence_unavailable",
];

test("every code has a non-empty Turkish message", () => {
  for (const code of ALL_CODES) {
    const message = appErrorMessage(code);
    assert.ok(message && message.length > 0, `${code} needs a message`);
    assert.equal(APP_ERROR_MESSAGES[code], message);
  }
});

test("AppError carries its code and is detectable", () => {
  const error = new AppError("permission_denied");
  assert.ok(isAppError(error));
  assert.equal(error.code, "permission_denied");
  assert.equal(toSafeErrorMessage(error), APP_ERROR_MESSAGES.permission_denied);
});

test("toSafeErrorMessage maps known DB markers WITHOUT echoing raw text", () => {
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
  for (const [raw, code] of cases) {
    assert.equal(toSafeErrorMessage(new Error(raw)), appErrorMessage(code), raw);
  }
});

test("an unknown raw error never leaks — returns the generic fallback", () => {
  const leaky = 'ERROR: relation "secret_table" does not exist at character 42; SELECT password FROM ...';
  const safe = toSafeErrorMessage(new Error(leaky));
  // Maps "does not exist" → migration_unavailable (safe), never the raw SQL.
  assert.equal(safe, appErrorMessage("migration_unavailable"));
  assert.ok(!safe.includes("secret_table"));
  assert.ok(!safe.includes("password"));

  const totallyUnknown = toSafeErrorMessage(new Error("kaboom at 0xDEADBEEF stack trace here"));
  assert.equal(totallyUnknown, "İşlem tamamlanamadı. Tekrar deneyin.");
  assert.ok(!totallyUnknown.includes("kaboom"));
});
