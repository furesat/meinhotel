// Pure builder for the reception-context guest PATCH.
//
// The compact reservation-workflow guest editor renders ONLY name/company/
// contact fields. This module pins the closed set of columns that edit writes,
// so profile fields it never shows — nationality, country, date_of_birth,
// gender, document type/number, address, zip, notes, consent — can never be
// clobbered. The server action builds its update from HERE, and a unit test
// asserts the excluded columns stay excluded for any input.

/** The only guest columns the reservation-context editor may write. */
export const RECEPTION_GUEST_EDIT_COLUMNS = [
  "first_name",
  "last_name",
  "company_name",
  "email",
  "phone",
  "city",
] as const;

/** Profile columns that must NEVER be touched by the reception-context editor. */
export const RECEPTION_GUEST_PRESERVED_COLUMNS = [
  "nationality",
  "country",
  "date_of_birth",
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
};

function clean(value: string | null | undefined): string | null {
  const trimmed = (value ?? "").trim();
  return trimmed.length ? trimmed : null;
}

/**
 * Build the guests UPDATE payload from the compact editor input — exactly the
 * six editable columns and nothing else. first_name/last_name coerce to "" (the
 * schema requires them NOT NULL); the other optional fields become null when
 * blank. No preserved profile column ever appears in the returned object.
 */
export function buildReceptionGuestPatch(input: ReceptionGuestEditInput): Record<string, string | null> {
  return {
    first_name: clean(input.firstName) ?? "",
    last_name: clean(input.lastName) ?? "",
    company_name: clean(input.companyName),
    email: clean(input.email),
    phone: clean(input.phone),
    city: clean(input.city),
  };
}
