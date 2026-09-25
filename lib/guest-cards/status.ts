export type GuestCardRequirementInput = {
  role: string;
  age_at_checkin?: number | null;
  legal_first_name?: string | null;
  legal_last_name?: string | null;
  birth_date?: string | null;
  nationality?: string | null;
  document_type?: string | null;
  document_number?: string | null;
  arrival_date?: string | null;
  departure_date?: string | null;
  // Austrian Gästeverzeichnis extras (Meldegesetz §10, Gästeverzeichnis-VO):
  address_line?: string | null;
  city?: string | null;
  zip?: string | null;
  country?: string | null;
  document_issue_date?: string | null;
  document_issued_by?: string | null;
};

const present = (value: unknown) => typeof value === "string" ? value.trim().length > 0 : value != null;

export function missingGuestCardFields(input: GuestCardRequirementInput) {
  const missing: string[] = [];
  const child = ["CHILD", "INFANT", "TEEN"].includes(input.role);
  if (!present(input.legal_first_name)) missing.push("legal_first_name");
  if (!present(input.legal_last_name)) missing.push("legal_last_name");
  if (child) {
    if (!present(input.birth_date) && input.age_at_checkin == null) missing.push("birth_date_or_age_at_checkin");
  } else {
    if (!present(input.birth_date)) missing.push("birth_date");
    if (!present(input.nationality)) missing.push("nationality");
    if (!present(input.document_type)) missing.push("document_type");
    if (!present(input.document_number)) missing.push("document_number");
  }
  if (!present(input.arrival_date)) missing.push("arrival_date");
  if (!present(input.departure_date)) missing.push("departure_date");
  return missing;
}

/** True for an Austrian citizen (code, country name, demonym or German name). */
export function isAustrianNationality(value: string | null | undefined): boolean {
  const v = (value ?? "").trim().toLowerCase();
  return ["at", "aut", "austria", "austrian", "österreich", "oesterreich", "österreichisch", "avusturya"].includes(v);
}

/**
 * Austrian guest register (Gästeverzeichnis, Meldegesetz 1991 §10 and the
 * Gästeverzeichnis-Verordnung):
 *  - every guest: family name, first name, date of birth, nationality, stay dates;
 *  - the registering (main) guest also: residence (street, postcode, town, state);
 *  - a registering guest who is NOT an Austrian citizen also: type, number,
 *    issue date and issuing authority / state of the travel document;
 *  - accompanying persons (spouse, children, travel group) are listed with
 *    name, date of birth and nationality only.
 */
export function missingAustrianGuestSheetFields(input: GuestCardRequirementInput): string[] {
  const missing: string[] = [];
  const mainGuest = input.role === "PRIMARY" || input.role === "PAYER";
  const child = ["CHILD", "INFANT", "TEEN"].includes(input.role);
  if (!present(input.legal_first_name)) missing.push("legal_first_name");
  if (!present(input.legal_last_name)) missing.push("legal_last_name");
  if (!present(input.birth_date) && !(child && input.age_at_checkin != null)) missing.push(child ? "birth_date_or_age_at_checkin" : "birth_date");
  if (!present(input.nationality)) missing.push("nationality");
  if (mainGuest) {
    if (!present(input.address_line)) missing.push("address_line");
    if (!present(input.zip)) missing.push("zip");
    if (!present(input.city)) missing.push("city");
    if (!present(input.country)) missing.push("country");
    if (present(input.nationality) && !isAustrianNationality(input.nationality)) {
      if (!present(input.document_type)) missing.push("document_type");
      if (!present(input.document_number)) missing.push("document_number");
      if (!present(input.document_issue_date)) missing.push("document_issue_date");
      if (!present(input.document_issued_by)) missing.push("document_issued_by");
    }
  }
  if (!present(input.arrival_date)) missing.push("arrival_date");
  if (!present(input.departure_date)) missing.push("departure_date");
  return missing;
}

/** Country-aware rule set: Austrian hotels follow the Gästeverzeichnis rules. */
export function missingGuestCardFieldsFor(hotelCountry: string | null | undefined, input: GuestCardRequirementInput): string[] {
  return (hotelCountry ?? "").trim().toUpperCase() === "AT" ? missingAustrianGuestSheetFields(input) : missingGuestCardFields(input);
}
