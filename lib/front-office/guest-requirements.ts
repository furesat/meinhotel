// Reservation guest requirements — reads the "guest" group of the hotel
// definition settings (Settings → Reservation → Guest) and enforces them when a
// NEW guest is captured while creating a reservation. Keeps the settings, the
// forms and the server action in sync from one place.

export type GuestRequirements = {
  email: boolean;
  phone: boolean;
  phoneOrEmailOrId: boolean;
  idDocument: boolean;
  birthDate: boolean;
  gender: boolean;
  nationality: boolean;
};

export const EMPTY_GUEST_REQUIREMENTS: GuestRequirements = {
  email: false,
  phone: false,
  phoneOrEmailOrId: false,
  idDocument: false,
  birthDate: false,
  gender: false,
  nationality: false,
};

function asObject(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

/** Extract the guest requirement flags from a hotel's `settings` JSON. */
export function readGuestRequirements(settings: unknown): GuestRequirements {
  const guest = asObject(asObject(asObject(settings).hotelDefinition).guest);
  const on = (key: string) => guest[key] === true;
  return {
    email: on("gReqEmail"),
    phone: on("gReqPhone"),
    phoneOrEmailOrId: on("gReqPhoneOrEmailOrId"),
    idDocument: on("gReqTcknOrPassport"),
    birthDate: on("gReqBirthDate"),
    gender: on("gReqGender"),
    nationality: on("gReqNationality"),
  };
}

export function anyGuestRequirement(req: GuestRequirements): boolean {
  return req.email || req.phone || req.phoneOrEmailOrId || req.idDocument || req.birthDate || req.gender || req.nationality;
}

// Guest columns collected from the reservation form for a new guest.
export type NewGuestFields = {
  email: string | null;
  phone: string | null;
  date_of_birth: string | null;
  nationality: string | null;
  gender: string | null;
  document_type: string | null;
  document_number: string | null;
};

const GENDERS = new Set(["female", "male", "diverse", "not_specified"]);

/**
 * Validate the captured guest fields against the hotel's requirements and return
 * the columns to store (only non-empty ones). Returns an error message string
 * when a required field is missing, otherwise the values to insert.
 */
export function collectNewGuestFields(
  read: (key: string) => string,
  req: GuestRequirements,
): { error: string } | { fields: NewGuestFields } {
  const email = read("guest_email").trim();
  const phone = read("guest_phone").trim();
  const dob = read("guest_dob").trim();
  const nationality = read("guest_nationality").trim();
  const gender = read("guest_gender").trim();
  const documentNumber = read("guest_document_number").trim();
  const documentType = read("guest_document_type").trim();

  if (req.email && !email) return { error: "Guest e-mail is required." };
  if (req.phone && !phone) return { error: "Guest phone is required." };
  if (req.phoneOrEmailOrId && !phone && !email && !documentNumber) return { error: "Enter at least one of phone, e-mail or ID document for the guest." };
  if (req.idDocument && !documentNumber) return { error: "Guest ID / passport number is required." };
  if (req.birthDate && !dob) return { error: "Guest date of birth is required." };
  if (req.nationality && !nationality) return { error: "Guest nationality is required." };
  if (req.gender && !gender) return { error: "Guest gender is required." };
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { error: "Enter a valid guest e-mail." };
  if (gender && !GENDERS.has(gender)) return { error: "Select a valid guest gender." };

  return {
    fields: {
      email: email || null,
      phone: phone || null,
      date_of_birth: dob || null,
      nationality: nationality || null,
      gender: gender || null,
      document_type: documentNumber ? documentType || "id_card" : null,
      document_number: documentNumber || null,
    },
  };
}
