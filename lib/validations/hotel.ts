import { z } from "zod";

const optionalText = z
  .string()
  .trim()
  .transform((value) => (value.length === 0 ? null : value))
  .optional();

export const createHotelSchema = z.object({
  name: z.string().trim().min(2, "Hotel name is required"),
  country: z.string().trim().length(2, "Use ISO country code, e.g. AT").toUpperCase().nullable().optional(),
  timezone: z.string().trim().min(3, "Timezone is required"),
  currency: z.string().trim().length(3, "Use ISO currency code, e.g. EUR").toUpperCase(),
  legal_name: optionalText,
  legal_address: optionalText,
  tax_id: optionalText,
  iban: optionalText,
  bic: optionalText,
  invoice_footer: optionalText,
});

export type CreateHotelInput = z.infer<typeof createHotelSchema>;
