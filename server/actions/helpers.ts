import { redirect } from "next/navigation";
import { buildErrorRedirect } from "@/lib/url/error-redirect";

export function formString(formData: FormData, key: string) {
  const value = formData.get(key);
  return typeof value === "string" ? value : "";
}

export function actionError(path: string, message: string): never {
  redirect(buildErrorRedirect(path, message));
}

/**
 * Turn a raw Postgres/Supabase error into a message a receptionist can act on.
 * Falls back to the original message for anything we do not specifically handle.
 */
export function describeDbError(error: { code?: string; message: string }, fallback?: string) {
  if (error.code === "23503" || /foreign key constraint/i.test(error.message)) {
    return "This record is still referenced by other data (for example reservations) and cannot be deleted. Cancel or reassign those records first.";
  }
  if (error.code === "23505" || /duplicate key|unique constraint/i.test(error.message)) {
    return "A record with these values already exists.";
  }
  return fallback ?? error.message;
}

/**
 * Validates an optional `redirect_to` form value so Server Actions can return the
 * user to where they started (e.g. the calendar) without enabling open redirects.
 * Only same-origin absolute paths are allowed.
 */
export function safeRedirectPath(value: string, fallback: string) {
  if (value.startsWith("/") && !value.startsWith("//") && !value.startsWith("/\\")) {
    return value;
  }
  return fallback;
}
