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
