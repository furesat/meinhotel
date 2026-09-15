// Input contracts for the PUBLIC website booking actions.
//
// Tenant safety: there is deliberately NO hotel_id in any schema. The tenant is
// resolved server-side from the routing key (domain / subdomain / slug), so a
// crafted payload cannot address another hotel — Zod also strips unknown keys.
//
// Price safety: the client may send WHAT it wants (room type, rate plan, extra
// ids and quantities) but never HOW MUCH it costs. Amounts are always
// recomputed server-side from the PMS rate engine and the hotel's extras.

import { z } from "zod";
import { MAX_CHILDREN, MAX_ROOMS } from "@/lib/website/stay";
import { WEBSITE_LOCALES } from "@/lib/website/locale";
import { PAYMENT_MODES } from "@/lib/website/payment";

const dateString = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "invalid_date");

const childAges = z
  .array(z.coerce.number().int().min(0).max(17))
  .max(MAX_CHILDREN)
  .optional()
  .transform((value) => value ?? []);

export const websiteStayInput = z.object({
  check_in: dateString,
  check_out: dateString,
  adults: z.coerce.number().int().min(1).max(12),
  child_ages: childAges,
  rooms: z.coerce.number().int().min(1).max(MAX_ROOMS).optional().transform((value) => value ?? 1),
});

export const websiteSearchInput = websiteStayInput.extend({
  tenant: z.string().trim().min(1).max(255),
  locale: z.enum(WEBSITE_LOCALES),
});

export const extraSelectionInput = z.object({
  extra_id: z.string().uuid(),
  quantity: z.coerce.number().int().min(1).max(99),
});

export const websiteQuoteInput = websiteSearchInput.extend({
  room_type_id: z.string().uuid(),
  rate_plan_id: z.string().uuid(),
  extras: z.array(extraSelectionInput).max(20).optional().transform((value) => value ?? []),
  payment_mode: z.enum(PAYMENT_MODES).optional(),
});

export const websiteBookingInput = websiteQuoteInput.extend({
  first_name: z.string().trim().min(1).max(120),
  last_name: z.string().trim().min(1).max(120),
  email: z.string().trim().email().max(200),
  phone: z.string().trim().min(5).max(40),
  country: z.string().trim().max(80).optional().transform((value) => value || null),
  address: z.string().trim().max(300).optional().transform((value) => value || null),
  birth_date: dateString.optional().or(z.literal("")).transform((value) => value || null),
  special_requests: z.string().trim().max(1000).optional().transform((value) => value || null),
  /** Makes a double submit (retry, double click, back button) a no-op. */
  idempotency_key: z.string().trim().min(8).max(64),
});

export type WebsiteSearchInput = z.infer<typeof websiteSearchInput>;
export type WebsiteQuoteInput = z.infer<typeof websiteQuoteInput>;
export type WebsiteBookingInput = z.infer<typeof websiteBookingInput>;
export type ExtraSelectionInput = z.infer<typeof extraSelectionInput>;
