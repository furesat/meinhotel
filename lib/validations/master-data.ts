import { z } from "zod";

const uuid = z.string().uuid("Invalid record id.");
const optionalUuid = z.string().uuid().optional().or(z.literal("")).transform((v) => v || null);
const checkbox = z.union([z.literal("on"), z.literal("true"), z.literal("1"), z.literal(""), z.boolean()]).optional().transform((v) => v === "on" || v === "true" || v === "1" || v === true);
const code = z.string().trim().min(1, "Code is required.").max(40).transform((v) => v.toUpperCase());

export const currencySchema = z.object({
  hotel_id: uuid,
  code: z.string().trim().regex(/^[A-Za-z]{3}$/u, "Use a 3-letter ISO code.").transform((v) => v.toUpperCase()),
  symbol: z.string().trim().max(8).optional().transform((v) => v ?? ""),
  decimals: z.coerce.number().int().min(0).max(4).default(2),
  exchange_rate: z.coerce.number().positive("Rate must be greater than 0.").default(1),
  auto_update: checkbox,
});
export const updateCurrencySchema = currencySchema.extend({ id: uuid });
export const currencyIdSchema = z.object({ id: uuid, hotel_id: uuid });

export const paymentMethodSchema = z.object({
  hotel_id: uuid,
  code,
  name: z.string().trim().min(1, "Name is required.").max(120),
  kind: z.enum(["cash", "card", "bank_transfer", "online"]),
  is_active: checkbox,
  sort_order: z.coerce.number().int().min(0).default(0),
});
export const updatePaymentMethodSchema = paymentMethodSchema.extend({ id: uuid });
export const paymentMethodIdSchema = z.object({ id: uuid, hotel_id: uuid });

export const posTableSchema = z.object({
  hotel_id: uuid,
  outlet_id: optionalUuid,
  name: z.string().trim().min(1, "Name is required.").max(80),
  capacity: z.coerce.number().int().positive().max(50).default(4),
  active: checkbox,
});
export const updatePosTableSchema = posTableSchema.extend({ id: uuid });
export const posTableIdSchema = z.object({ id: uuid, hotel_id: uuid });
