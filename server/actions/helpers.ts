import { redirect } from "next/navigation";
import { getCurrentMembership, requireUser } from "@/lib/auth";
import { hasPermission, type HotelPermission } from "@/lib/auth/permissions";
import { buildErrorRedirect, buildNoticeRedirect } from "@/lib/url/error-redirect";
import { createClient } from "@/lib/supabase/server";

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
 * Stops a form action before it writes when the role may not do this or the
 * posted hotel is not the user's. The database refuses such writes too, but an
 * update it filters out reports no error and would look like a success.
 */
export async function requireFormPermission(permission: HotelPermission, errorPath: string, postedHotelId?: string) {
  const user = await requireUser();
  const membership = await getCurrentMembership(user.id);
  if (!membership || (postedHotelId !== undefined && postedHotelId !== membership.hotel.id) || !hasPermission(membership.role, permission)) {
    actionError(errorPath, "Permission denied.");
  }
  return membership;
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
