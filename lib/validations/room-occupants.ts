import { z } from "zod";

const uuid = z.string().uuid("Invalid record id.");
const optionalText = z.string().trim().max(1000).optional().transform((v) => v || null);
export const stayGuestRoles = ["PRIMARY", "ACCOMPANYING", "CHILD", "INFANT", "TEEN", "SHARER", "PAYER"] as const;
export const stayGuestStatuses = ["EXPECTED", "IN_HOUSE", "DEPARTED", "REMOVED", "NO_SHOW"] as const;

function validateOccupant(data: { role: string; age_at_checkin?: number | null; arrival_date: string; departure_date: string }, ctx: z.RefinementCtx) {
  if (data.departure_date <= data.arrival_date) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["departure_date"], message: "Departure must be after arrival." });
  if (["CHILD", "INFANT", "TEEN"].includes(data.role) && data.age_at_checkin == null) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["age_at_checkin"], message: "Children, infants, and teens need age at check-in." });
}

const ageField = z.coerce.number().int().min(0).optional().or(z.literal("")).transform((v) => v === "" ? null : v ?? null);
const occupantShape = z.object({
  room_stay_id: uuid,
  guest_id: uuid,
  role: z.enum(stayGuestRoles).default("ACCOMPANYING"),
  age_at_checkin: ageField,
  arrival_date: z.string().trim().min(1, "Arrival date is required."),
  departure_date: z.string().trim().min(1, "Departure date is required."),
  folio_window: z.string().trim().min(1).max(80).default("main"),
  is_payer: z.coerce.boolean().default(false),
  create_guest_card: z.coerce.boolean().default(false),
  notes: optionalText,
});

export const addExistingStayGuestSchema = occupantShape.superRefine(validateOccupant);
export const createAndAddStayGuestSchema = occupantShape.omit({ guest_id: true }).extend({
  first_name: z.string().trim().max(120).optional().transform((v) => v || null),
  last_name: z.string().trim().min(1, "Last name is required.").max(120),
  phone: z.string().trim().max(80).optional().transform((v) => v || null),
  email: z.string().trim().email().optional().or(z.literal("")).transform((v) => v || null),
  date_of_birth: z.string().trim().optional().transform((v) => v || null),
  nationality: z.string().trim().max(80).optional().transform((v) => v || null),
}).superRefine(validateOccupant);

export const stayGuestIdSchema = z.object({ id: uuid });
export const setPrimaryStayGuestSchema = z.object({ id: uuid });
export const assignFolioWindowSchema = z.object({ id: uuid, folio_window: z.string().trim().min(1).max(80) });
export const occupantStatusSchema = z.object({ id: uuid, occupant_status: z.enum(stayGuestStatuses) });
