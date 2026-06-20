import { z } from "zod";

export const uuid = z.string().uuid("Invalid record id.");
const nullableTrimmed = z.string().trim().optional().transform((value) => value || null);
const checkbox = z.union([z.literal("on"), z.literal("true"), z.literal("1"), z.boolean()]).optional().transform((value) => value === "on" || value === "true" || value === "1" || value === true);
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:MM time.");

export const propertySettingsSchema = z.object({
  name: z.string().trim().min(1).max(160),
  address_street: nullableTrimmed,
  address_zip: nullableTrimmed,
  address_city: nullableTrimmed,
  country: nullableTrimmed,
  contact_phone: nullableTrimmed,
  contact_email: z.string().trim().email().optional().or(z.literal("")).transform((v) => v || null),
  website: nullableTrimmed,
  timezone: z.string().trim().min(1).max(80),
  currency: z.string().trim().regex(/^[A-Z]{3}$/),
  default_language: z.enum(["de", "tr"]),
  checkin_time: time,
  checkout_time: time,
});

export const billingSettingsSchema = z.object({
  legal_name: nullableTrimmed,
  legal_address: nullableTrimmed,
  tax_id: nullableTrimmed,
  commercial_register: nullableTrimmed,
  iban: nullableTrimmed,
  bic: nullableTrimmed,
  invoice_footer: nullableTrimmed,
  city_tax_cents: z.coerce.number().int().min(0),
});

export const taxRateSchema = z.object({
  hotel_id: uuid,
  name: z.string().trim().min(1).max(120),
  rate_percent: z.coerce.number().min(0).max(100),
  kind: z.enum(["accommodation", "food", "other", "city_tax"]),
  is_active: checkbox,
});
export const updateTaxRateSchema = taxRateSchema.extend({ id: uuid });

export const operationalSettingsSchema = z.object({
  auto_dirty_on_checkout: checkbox,
  require_inspection_before_sellable: checkbox,
  default_reservation_status: z.enum(["inquiry", "confirmed"]),
  cash_handling_enabled: checkbox,
  fiscalization_mode: z.enum(["none", "provider"]),
  fiscal_provider_name: nullableTrimmed,
  fiscal_provider_credentials: nullableTrimmed,
});

export const productSchema = z.object({
  hotel_id: uuid,
  code: nullableTrimmed,
  name: z.string().trim().min(1, "Name is required.").max(160),
  category: nullableTrimmed,
  kind: z.enum(["accommodation", "food", "extra", "city_tax"]),
  unit_price_gross_cents: z.coerce.number().int(),
  is_active: checkbox,
});
export const updateProductSchema = productSchema.extend({ id: uuid });

export const memberRoleSchema = z.object({ member_id: uuid, role: z.enum(["owner", "staff"]) });
export const memberRemoveSchema = z.object({ member_id: uuid });
