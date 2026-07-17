// Validation schema for the PUBLIC booking form. Extracted from the server
// action so it can be unit-tested (a "use server" module may only export async
// functions) and so there is exactly ONE definition of the accepted input.
//
// Tenant safety: there is deliberately NO hotel_id here. The hotel is resolved
// server-side from the slug (see lib/booking/resolve-hotel.ts). Even if a
// crafted request smuggles a hotel_id field, Zod drops unknown keys, so it can
// never reach a query.

import { z } from "zod";

export const publicBookingSchema = z.object({
  slug: z.string().min(1),
  room_type_id: z.string().uuid(),
  rate_plan_id: z.string().uuid(),
  check_in: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  check_out: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  adults: z.coerce.number().int().min(1).max(12),
  child_ages: z
    .string()
    .optional()
    .transform((v) =>
      (v ?? "")
        .split(/[,;\s]+/)
        .map((part) => part.trim())
        .filter(Boolean)
        .map(Number)
        .filter((age) => Number.isInteger(age) && age >= 0 && age <= 17),
    ),
  first_name: z.string().trim().min(1).max(120),
  last_name: z.string().trim().min(1).max(120),
  email: z.string().trim().email().max(200),
  phone: z.string().trim().min(5).max(40),
  birth_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal("")),
  note: z.string().trim().max(1000).optional(),
});

export type PublicBookingInput = z.infer<typeof publicBookingSchema>;
