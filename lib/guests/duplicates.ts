/* eslint-disable @typescript-eslint/no-explicit-any */
// Guest duplicate control — reads the "guest" settings group's duplicate
// toggles (Settings → Guest: gDupPhone / gDupEmail / gDupPassport) and blocks
// creating a second guest with the same phone / e-mail / ID number. Used by
// the guests actions and by the new-guest-from-reservation paths.

export type GuestDuplicateChecks = {
  phone: boolean;
  email: boolean;
  passport: boolean;
};

export const EMPTY_GUEST_DUPLICATE_CHECKS: GuestDuplicateChecks = {
  phone: false,
  email: false,
  passport: false,
};

function asObject(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

/** Extract the duplicate-control flags from a hotel's `settings` JSON. */
export function readGuestDuplicateChecks(settings: unknown): GuestDuplicateChecks {
  const guest = asObject(asObject(asObject(settings).hotelDefinition).guest);
  return {
    phone: guest.gDupPhone === true,
    email: guest.gDupEmail === true,
    passport: guest.gDupPassport === true,
  };
}

export function anyGuestDuplicateCheck(checks: GuestDuplicateChecks): boolean {
  return checks.phone || checks.email || checks.passport;
}

export type GuestDuplicateValues = {
  email?: string | null;
  phone?: string | null;
  documentNumber?: string | null;
};

/** The enabled (column, value) pairs that actually need a lookup. Pure, testable. */
export function guestDuplicateRules(checks: GuestDuplicateChecks, values: GuestDuplicateValues) {
  const rules: { column: string; value: string; label: string }[] = [];
  if (checks.email && values.email?.trim()) rules.push({ column: "email", value: values.email.trim(), label: "e-mail" });
  if (checks.phone && values.phone?.trim()) rules.push({ column: "phone", value: values.phone.trim(), label: "phone" });
  if (checks.passport && values.documentNumber?.trim()) rules.push({ column: "document_number", value: values.documentNumber.trim(), label: "ID/passport number" });
  return rules;
}

/**
 * Look for an existing guest that collides with the enabled duplicate rules.
 * Returns an error message to show, or null when there is no collision.
 * Lookup failures (e.g. a column missing on an old schema) never block.
 */
export async function findGuestDuplicateError(
  supabase: any,
  hotelId: string,
  checks: GuestDuplicateChecks,
  values: GuestDuplicateValues,
  excludeGuestId?: string,
): Promise<string | null> {
  for (const rule of guestDuplicateRules(checks, values)) {
    let query = supabase
      .from("guests")
      .select("id, first_name, last_name")
      .eq("hotel_id", hotelId)
      .ilike(rule.column, rule.value);
    if (excludeGuestId) query = query.neq("id", excludeGuestId);
    const { data, error } = await query.limit(1);
    if (error) continue;
    const existing = data?.[0];
    if (existing) {
      const name = [existing.first_name, existing.last_name].filter(Boolean).join(" ").trim();
      return `A guest with this ${rule.label} already exists${name ? ` (${name})` : ""}. Duplicate guests are blocked by the hotel settings.`;
    }
  }
  return null;
}
