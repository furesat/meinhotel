import { redirect } from "next/navigation";
import { buildErrorRedirect, buildNoticeRedirect } from "@/lib/url/error-redirect";
import { createClient } from "@/lib/supabase/server";
import type { SupportedLocale } from "@/lib/localization/registry";

export function formString(formData: FormData, key: string) {
  const value = formData.get(key);
  return typeof value === "string" ? value : "";
}

export function actionError(path: string, message: string): never {
  redirect(buildErrorRedirect(path, message));
}

/**
 * Redirect back with a success confirmation. Use it wherever a plain redirect
 * would leave the operator unable to tell "it worked" from "nothing happened".
 */
export function actionNotice(path: string, message: string): never {
  redirect(buildNoticeRedirect(path, message));
}

const DB_ERROR_MESSAGES: Record<SupportedLocale, { referenced: string; duplicate: string; generic: string }> = {
  de: {
    referenced: "Dieser Datensatz wird noch von anderen Daten verwendet, zum Beispiel von Reservierungen, und kann nicht gelöscht werden. Stornieren Sie die abhängigen Datensätze oder ordnen Sie sie zuerst neu zu.",
    duplicate: "Ein Datensatz mit diesen Werten ist bereits vorhanden.",
    generic: "Die Aktion konnte wegen eines Datenbankfehlers nicht abgeschlossen werden. Bitte versuchen Sie es erneut.",
  },
  tr: {
    referenced: "Bu kayıt hâlâ başka veriler, örneğin rezervasyonlar, tarafından kullanılıyor ve silinemez. Önce bağlı kayıtları iptal edin veya yeniden atayın.",
    duplicate: "Bu değerlere sahip bir kayıt zaten mevcut.",
    generic: "Veritabanı hatası nedeniyle işlem tamamlanamadı. Lütfen tekrar deneyin.",
  },
  en: {
    referenced: "This record is still referenced by other data, for example reservations, and cannot be deleted. Cancel or reassign those records first.",
    duplicate: "A record with these values already exists.",
    generic: "The action could not be completed because of a database error. Please try again.",
  },
};

/**
 * Turn a raw Postgres/Supabase error into a safe message a receptionist can act on.
 * Raw database text is never echoed. A caller-supplied fallback is used only when
 * it matches the selected language; non-English call sites should pass a localized
 * fallback or omit it to receive the localized generic message.
 */
export function describeDbError(
  error: { code?: string; message: string },
  fallback?: string,
  locale: SupportedLocale = "en",
) {
  const messages = DB_ERROR_MESSAGES[locale];
  if (error.code === "23503" || /foreign key constraint/i.test(error.message)) {
    return messages.referenced;
  }
  if (error.code === "23505" || /duplicate key|unique constraint/i.test(error.message)) {
    return messages.duplicate;
  }
  return fallback ?? messages.generic;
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

export async function logServerActionError(input: {
  errorType?: string;
  message: string;
  componentContext: string;
  stackTrace?: string | null;
  routePath?: string | null;
  menuContext?: string | null;
}) {
  try {
    const supabase = await createClient();
    await supabase.rpc("log_system_error", {
      p_error_type: input.errorType ?? "SERVER_ACTION_ERROR",
      p_message: input.message || "Server action failed.",
      p_stack_trace: input.stackTrace ?? null,
      p_component_context: input.componentContext,
      p_page_url: input.routePath ?? null,
      p_route_path: input.routePath ?? null,
      p_menu_context: input.menuContext ?? null,
      p_user_agent: null,
    });
  } catch {
    // Error logging must never block the user-facing action redirect.
  }
}

export async function actionErrorLogged(path: string, message: string, componentContext: string): Promise<never> {
  await logServerActionError({
    errorType: "SERVER_ACTION_ERROR",
    message,
    componentContext,
    routePath: path,
  });
  actionError(path, message);
}
