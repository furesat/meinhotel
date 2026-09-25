import { z } from "zod";

const uuid = z.string().uuid("Invalid record id.");
const optionalText = z.string().trim().max(1000).optional().transform((v) => v || null);
const optionalDate = z.string().trim().optional().transform((v) => v || null);
export const guestCardStatuses = ["DRAFT", "COMPLETED", "VERIFIED", "CANCELLED"] as const;
export const guestCardPoliceStatuses = ["NOT_READY", "READY", "SENT", "ACCEPTED", "REJECTED"] as const;

export const guestCardUpdateSchema = z.object({
  id: uuid,
  legal_first_name: optionalText,
  legal_last_name: optionalText,
  birth_date: optionalDate,
  nationality: optionalText,
  document_type: optionalText,
  document_number: optionalText,
  document_issue_date: optionalDate,
  document_issued_by: optionalText,
  address_line: optionalText,
  city: optionalText,
  zip: optionalText,
  country: optionalText,
  arrival_date: z.string().trim().min(1),
  departure_date: z.string().trim().min(1),
  signature: optionalText,
  privacy_consent: z.coerce.boolean().default(false),
  marketing_consent: z.coerce.boolean().default(false),
  police_status: z.enum(guestCardPoliceStatuses).default("NOT_READY"),
}).superRefine((data, ctx) => {
  if (data.departure_date <= data.arrival_date) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["departure_date"], message: "Departure must be after arrival." });
});

export const guestCardIdSchema = z.object({ id: uuid });
export type GuestCardLike = z.infer<typeof guestCardUpdateSchema> & { completion_status?: string | null };
