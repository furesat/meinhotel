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
  country: z.string().trim().toUpperCase().regex(/^[A-Z]{2}$/, "Use ISO country code, e.g. AT").optional().or(z.literal("")).transform((v) => v || null),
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

export const MEMBER_ROLES = ["owner", "manager", "front_office", "housekeeping", "accounting", "staff"] as const;
export const memberRoleSchema = z.object({ member_id: uuid, role: z.enum(MEMBER_ROLES) });
export const memberRemoveSchema = z.object({ member_id: uuid });
export const memberAddSchema = z.object({ email: z.string().trim().email("Enter a valid email."), role: z.enum(MEMBER_ROLES) });

const code = z.string().trim().min(1, "Code is required.").max(40).transform((v) => v.toUpperCase());
const money = z.coerce.number().int().min(0);
const optionalUuid = z.string().uuid().optional().or(z.literal("")).transform((v) => v || null);
const optionalPercent = z.union([z.literal(""), z.coerce.number().min(0).max(100)]).optional().transform((v) => (v === "" || v === undefined ? null : v));
const optionalInt = z.union([z.literal(""), z.coerce.number().int().min(0)]).optional().transform((v) => (v === "" || v === undefined ? null : v));

export const boardTypeSchema = z.object({ hotel_id: uuid, code, name: z.string().trim().min(1).max(120), description: nullableTrimmed, adult_extra_price_cents: money, child_extra_price_cents: money, unit_extra_price_cents: money, is_active: checkbox });
export const updateBoardTypeSchema = boardTypeSchema.extend({ id: uuid });
export const rateTypeSchema = z.object({ hotel_id: uuid, code, name: z.string().trim().min(1).max(120), description: nullableTrimmed, currency: z.string().trim().regex(/^[A-Z]{3}$/), is_active: checkbox, is_default: checkbox });
export const updateRateTypeSchema = rateTypeSchema.extend({ id: uuid });

// Departman Grup Tanımları (Setup 05)
export const departmentGroupSchema = z.object({ hotel_id: uuid, name: z.string().trim().min(1).max(120), is_active: checkbox });
export const updateDepartmentGroupSchema = departmentGroupSchema.extend({ id: uuid });

// Departman Tanımları (Setup 04) — Eptera-parity fields, all optional/defaulted.
export const departmentSchema = z.object({ hotel_id: uuid, code, name: z.string().trim().min(1).max(120), type: z.enum(["revenue","payment","operational"]), default_revenue_code_id: optionalUuid, department_group_id: optionalUuid, invoice_name: nullableTrimmed, account_code: nullableTrimmed, extra_code: nullableTrimmed, department_group2: nullableTrimmed, food_warehouse: nullableTrimmed, beverage_warehouse: nullableTrimmed, pos_display_order: optionalInt, bkm_id: nullableTrimmed, mobile_pos_active: checkbox, digital_pos_active: checkbox, printer_service: checkbox, cloud_printer: checkbox, document_number_required: checkbox, spa_active: checkbox, golf_active: checkbox, is_active: checkbox });
export const updateDepartmentSchema = departmentSchema.extend({ id: uuid });

// Gelir Kodu Tanımları (Setup 06) — Eptera-parity fields.
export const revenueCodeSchema = z.object({ hotel_id: uuid, code, name: z.string().trim().min(1).max(120), department_id: optionalUuid, kind: z.enum(["accommodation","food","beverage","extra","city_tax","payment","refund"]), tax_rate_id: optionalUuid, default_price_cents: money, extra_code: nullableTrimmed, tax2_percent: optionalPercent, tax3_percent: optionalPercent, accommodation_tax: checkbox, discount_allowed: checkbox, cash_register_type: nullableTrimmed, revenue_main_group: nullableTrimmed, invoice_revenue_group: nullableTrimmed, tax_exemption_code: nullableTrimmed, is_active: checkbox, posts_to_folio: checkbox });
export const updateRevenueCodeSchema = revenueCodeSchema.extend({ id: uuid });

// ── Reservation classification & rules (markets/segments/sources/reasons/cancellation) ──
const optionalNumber = z.union([z.literal(""), z.coerce.number().min(0)]).optional().transform((v) => (v === "" || v === undefined ? null : v));
export const SOURCE_CATEGORIES = ["direct", "agency", "ota", "walk_in", "corporate", "other"] as const;
export const REASON_TYPES = ["cancellation", "room_change", "upgrade", "downgrade", "late_checkout", "early_checkout", "no_show", "queue", "discount", "other"] as const;
export const PENALTY_TYPES = ["none", "first_night", "percentage", "full", "fixed"] as const;

export const marketSchema = z.object({ hotel_id: uuid, code, name: z.string().trim().min(1).max(120), description: nullableTrimmed, is_active: checkbox });
export const updateMarketSchema = marketSchema.extend({ id: uuid });
export const segmentGroupSchema = z.object({ hotel_id: uuid, name: z.string().trim().min(1).max(120), is_active: checkbox });
export const updateSegmentGroupSchema = segmentGroupSchema.extend({ id: uuid });
export const segmentSchema = z.object({ hotel_id: uuid, code, name: z.string().trim().min(1).max(120), segment_group_id: optionalUuid, is_active: checkbox });
export const updateSegmentSchema = segmentSchema.extend({ id: uuid });
export const sourceCodeSchema = z.object({ hotel_id: uuid, code, name: z.string().trim().min(1).max(120), category: z.enum(SOURCE_CATEGORIES), is_active: checkbox });
export const updateSourceCodeSchema = sourceCodeSchema.extend({ id: uuid });
export const reasonSchema = z.object({ hotel_id: uuid, code, name: z.string().trim().min(1).max(120), reason_type: z.enum(REASON_TYPES), is_active: checkbox });
export const updateReasonSchema = reasonSchema.extend({ id: uuid });
export const cancellationRuleSchema = z.object({ hotel_id: uuid, code, name: z.string().trim().min(1).max(120), days_before_arrival: optionalInt, penalty_type: z.enum(PENALTY_TYPES), penalty_value: optionalNumber, option_days: optionalInt, description: nullableTrimmed, is_active: checkbox });
export const updateCancellationRuleSchema = cancellationRuleSchema.extend({ id: uuid });
export const definitionProductSchema = z.object({ hotel_id: uuid, code: nullableTrimmed, name: z.string().trim().min(1).max(160), department_id: optionalUuid, revenue_code_id: optionalUuid, tax_rate_id: optionalUuid, price_gross_cents: money, unit: nullableTrimmed, is_active: checkbox, description: nullableTrimmed });
export const updateDefinitionProductSchema = definitionProductSchema.extend({ id: uuid });
export const agencySchema = z.object({ hotel_id: uuid, code, name: z.string().trim().min(1).max(160), type: z.enum(["agency","company","tour_operator","ota"]), contact_person: nullableTrimmed, email: z.string().trim().email().optional().or(z.literal("")).transform((v)=>v||null), phone: nullableTrimmed, address: nullableTrimmed, tax_id: nullableTrimmed, commission_percent: z.coerce.number().min(0).max(100), default_rate_type_id: optionalUuid, default_payment_terms: nullableTrimmed, is_active: checkbox, notes: nullableTrimmed });
export const updateAgencySchema = agencySchema.extend({ id: uuid });
export const channelSchema = z.object({ hotel_id: uuid, name: z.string().trim().min(1).max(160), channel_type: z.string().trim().min(1).max(80), agency_id: optionalUuid, is_active: checkbox });
export const updateChannelSchema = channelSchema.extend({ id: uuid });
