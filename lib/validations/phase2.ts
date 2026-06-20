import { z } from "zod";
import { housekeepingStatuses } from "@/types/domain";

const nullableTrimmed = z.string().trim().optional().transform((value) => value || null);
const uuid = z.string().uuid("Invalid record id.");

export const roomCategorySchema = z.object({
  hotel_id: uuid,
  name: z.string().trim().min(1, "Category name is required.").max(120),
  code: nullableTrimmed,
  max_occupancy: z.coerce.number().int().min(1).max(20).default(2),
  base_price_cents: z.coerce.number().int().min(0).optional().transform((value) => Number.isFinite(value) ? value : null).nullable(),
  description: nullableTrimmed,
});

export const updateRoomCategorySchema = roomCategorySchema.extend({ id: uuid });

export const roomSchema = z.object({
  hotel_id: uuid,
  category_id: uuid,
  number: z.string().trim().min(1, "Room number is required.").max(40),
  floor: nullableTrimmed,
  housekeeping_status: z.enum(housekeepingStatuses).default("clean"),
  notes: nullableTrimmed,
});

export const updateRoomSchema = roomSchema.extend({ id: uuid });

const dateOnly = z.string().optional().transform((value) => value || null);
const checkbox = z.union([z.literal("on"), z.literal("true"), z.literal("1"), z.literal(""), z.boolean()]).optional().transform((value) => value === "on" || value === "true" || value === "1" || value === true);

export const guestSchema = z.object({
  hotel_id: uuid,
  first_name: nullableTrimmed,
  last_name: z.string().trim().min(1, "Last name is required.").max(120),
  gender: z.enum(["female", "male", "diverse", "not_specified"]).optional().or(z.literal("")).transform((value) => value || null),
  date_of_birth: dateOnly,
  nationality: nullableTrimmed,
  language: nullableTrimmed,
  vip: checkbox,
  blacklist: checkbox,
  marketing_consent: checkbox,
  email: z.string().trim().email("Enter a valid email.").optional().or(z.literal("")).transform((value) => value || null),
  phone: nullableTrimmed,
  secondary_phone: nullableTrimmed,
  address_line: nullableTrimmed,
  zip: nullableTrimmed,
  city: nullableTrimmed,
  country: nullableTrimmed,
  document_type: nullableTrimmed,
  document_number: nullableTrimmed,
  document_issued_by: nullableTrimmed,
  document_expiry_date: dateOnly,
  place_of_birth: nullableTrimmed,
  company_name: nullableTrimmed,
  tax_id: nullableTrimmed,
  billing_address: nullableTrimmed,
  room_preference: nullableTrimmed,
  bed_preference: nullableTrimmed,
  smoking_preference: z.enum(["non_smoking", "smoking", "no_preference"]).optional().or(z.literal("")).transform((value) => value || null),
  allergy_notes: nullableTrimmed,
  special_requests: nullableTrimmed,
  notes: nullableTrimmed,
  internal_warning: nullableTrimmed,
});

export const updateGuestSchema = guestSchema.extend({ id: uuid });
