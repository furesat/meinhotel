// Structured result builders for contextual reference mutations.
//
// The one rule this module exists to enforce: a create/update result that the
// browser sees NEVER contains raw Postgres or PostgREST text. Every driver
// error is mapped to a closed `ReferenceErrorCode`; the original message is for
// server logs only. Pure — no Supabase, no React.

import type {
  ReferenceErrorCode,
  ReferenceMutationResult,
  ReferenceOption,
} from "@/lib/reference-management/types";

export function okResult(option: ReferenceOption): ReferenceMutationResult {
  return { ok: true, option };
}

export function failResult(
  code: ReferenceErrorCode,
  message: string,
  extra?: {
    fieldErrors?: Record<string, string>;
    duplicateCandidates?: Array<{ id: string; label: string; subtitle?: string | null }>;
  },
): ReferenceMutationResult {
  return { ok: false, code, message, ...extra };
}

/** Shape of a Supabase/PostgREST error we might receive server-side. */
export type DriverError = { code?: string | null; message?: string | null } | null | undefined;

/**
 * Classify a driver error into a safe code WITHOUT leaking its text. The caller
 * supplies an already-localized fallback message for the `unknown`/`duplicate`
 * cases so the user sees no SQL. Postgres error codes:
 *   23505 unique_violation, 23503 fk_violation, 23514 check_violation.
 */
export function classifyDriverError(error: DriverError): ReferenceErrorCode {
  const code = error?.code ?? "";
  const message = error?.message ?? "";
  if (code === "23505" || /duplicate key|unique constraint/i.test(message)) return "duplicate";
  if (code === "23503" || /foreign key constraint/i.test(message)) return "conflict";
  if (code === "42501" || /row-level security|permission denied/i.test(message)) return "permission";
  return "unknown";
}

/** True when the error means "a record with these values already exists". */
export function isDuplicateError(error: DriverError): boolean {
  return classifyDriverError(error) === "duplicate";
}
