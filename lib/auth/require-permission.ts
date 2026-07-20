import "server-only";

// Server-side authorization gate. EVERY sensitive server action calls this
// before mutating data — hiding a button, disabling it, or the client command
// context are never trusted. The role is read only from `hotel_members` (the
// authenticated session's user), never from user-editable auth metadata.

import { requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { AppError } from "@/lib/app-errors";
import {
  hasPermission,
  isHotelMemberRole,
  type HotelMemberRole,
  type HotelPermission,
} from "@/lib/auth/permissions";

export type HotelPermissionGrant = {
  userId: string;
  hotelId: string;
  role: HotelMemberRole;
};

/**
 * Resolve the caller's role for `hotelId` and assert it holds `permission`.
 * Throws a typed `AppError` (never raw DB text) on any failure and logs the
 * denial without guest personal data. Returns the typed role on success.
 */
export async function requireHotelPermission(
  hotelId: string,
  permission: HotelPermission,
): Promise<HotelPermissionGrant> {
  const user = await requireUser();
  const supabase = await createClient();

  const { data, error } = await supabase
    .from("hotel_members")
    .select("role")
    .eq("hotel_id", hotelId)
    .eq("user_id", user.id)
    .maybeSingle();

  const role = (data as { role?: string } | null)?.role;

  // Missing membership, DB error, or a role outside the known set → fail closed.
  if (error || !role || !isHotelMemberRole(role)) {
    logDenied({ userId: user.id, hotelId, permission, role: role ?? null });
    throw new AppError("permission_denied");
  }

  if (!hasPermission(role, permission)) {
    logDenied({ userId: user.id, hotelId, permission, role });
    throw new AppError("role_not_allowed");
  }

  return { userId: user.id, hotelId, role };
}

/**
 * Non-throwing variant for read paths / capability probes: returns the grant or
 * `null`. Never leaks why (missing membership vs. insufficient role).
 */
export async function checkHotelPermission(
  hotelId: string,
  permission: HotelPermission,
): Promise<HotelPermissionGrant | null> {
  try {
    return await requireHotelPermission(hotelId, permission);
  } catch {
    return null;
  }
}

// Denial log carries only ids + the attempted permission/role — no guest data.
function logDenied(input: {
  userId: string;
  hotelId: string;
  permission: HotelPermission;
  role: string | null;
}) {
  console.warn("pms:authz-denied", {
    userId: input.userId,
    hotelId: input.hotelId,
    permission: input.permission,
    role: input.role,
  });
}
