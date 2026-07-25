// Pure builder for the reception-context guest PATCH.
//
// The reservation-workflow guest editor is CONTEXT-AWARE: the primary editor
// shows name + contact, an accompanying adult shows name + nationality, a child
// shows name + nationality + date of birth. The pencil is an EXPLICIT profile
// edit that must PATCH exactly the fields it presented and leave every field it
// did NOT present untouched. This builder enforces that: a column is written
// only when its key is present (defined) in the input; first_name/last_name are
// always written (schema NOT NULL). A column whose key is absent is never in the
// payload, so it is preserved. The server action builds its update from HERE, and
// a unit test asserts the presented-only contract.

/** The columns the reception-context editor MAY write (when presented). */
export const RECEPTION_GUEST_EDIT_COLUMNS = [
  "first_name",
  "last_name",
  "company_name",
  "email",
  "phone",
  "city",
  "nationality",
  "date_of_birth",
] as const;

/** Profile columns that are NEVER touched by the reception-context editor (it has
 *  no field for them, so they are always preserved). */
export const RECEPTION_GUEST_PRESERVED_COLUMNS = [
  "country",
  "gender",
  "document_type",
  "document_number",
  "address_line",
  "zip",
  "notes",
] as const;

export type ReceptionGuestEditInput = {
  firstName: string;
  lastName: string;
  companyName?: string | null;
  email?: string | null;
  phone?: string | null;
  city?: string | null;
  /** Presented only by the accompanying/child editors (explicit profile edit). */
  nationality?: string | null;
  /** Presented only by the child editor (explicit profile edit). */
  dateOfBirth?: string | null;
};

function clean(value: string | null | undefined): string | null {
  const trimmed = (value ?? "").trim();
  return trimmed.length ? trimmed : null;
}

/**
 * Build the guests UPDATE payload from a context-aware editor input. Writes ONLY
 * the fields the editor PRESENTED: first_name/last_name always (schema NOT NULL,
 * coerced to ""); every other column only when its key is present in the input
 * (blank -> null). A field the editor did not present is absent from the payload,
 * so the stored profile value is preserved.
 */
export function buildReceptionGuestPatch(input: ReceptionGuestEditInput): Record<string, string | null> {
  const patch: Record<string, string | null> = {
    first_name: clean(input.firstName) ?? "",
    last_name: clean(input.lastName) ?? "",
  };
  if ("companyName" in input) patch.company_name = clean(input.companyName);
  if ("email" in input) patch.email = clean(input.email);
  if ("phone" in input) patch.phone = clean(input.phone);
  if ("city" in input) patch.city = clean(input.city);
  if ("nationality" in input) patch.nationality = clean(input.nationality);
  if ("dateOfBirth" in input) patch.date_of_birth = clean(input.dateOfBirth);
  return patch;
}
