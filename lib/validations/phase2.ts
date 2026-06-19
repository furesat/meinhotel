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

export const guestSchema = z.object({
  hotel_id: uuid,
  first_name: nullableTrimmed,
  last_name: z.string().trim().min(1, "Last name is required.").max(120),
  email: z.string().trim().email("Enter a valid email.").optional().or(z.literal("")).transform((value) => value || null),
  phone: nullableTrimmed,
  address_line: nullableTrimmed,
  city: nullableTrimmed,
  zip: nullableTrimmed,
  country: nullableTrimmed,
  date_of_birth: z.string().optional().transform((value) => value || null),
  nationality: nullableTrimmed,
  notes: nullableTrimmed,
});

export const updateGuestSchema = guestSchema.extend({ id: uuid });
