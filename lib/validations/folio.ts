import { z } from "zod";
import { parseMoneyDisplayToCents } from "@/lib/money/display";

const uuid = z.string().uuid("Invalid record id.");
const optionalUuid = z.string().uuid().optional().or(z.literal("")).transform((v) => v || null);
const optionalText = z.string().trim().max(1000).optional().transform((v) => v || null);

export const idempotencyKey = z
  .string()
  .trim()
  .min(8, "A valid operation token is required.")
  .max(200)
  .regex(/^[A-Za-z0-9:_.-]+$/, "A valid operation token is required.");

// Backwards-compatible export used by folio/POS/reservation pricing surfaces.
// Semantics are now canonical across the PMS: 1 => 1.00 major currency unit.
export function displayToCents(value: unknown) {
  return parseMoneyDisplayToCents(value);
}

export const folioChargeSchema = z.object({
  reservation_id: uuid,
  department_id: optionalUuid,
  revenue_code_id: optionalUuid,
  product_id: optionalUuid,
  description: z.string().trim().min(1).max(300),
  quantity: z.coerce.number().positive().default(1),
  unit_price_gross_cents: z.preprocess((v) => v || undefined, z.coerce.number().int().optional()),
  unit_price_display: z.string().optional(),
  tax_rate_percent: z.coerce.number().min(0).max(100).default(0),
  posting_date: z.string().trim().min(1),
  target_window: z.string().trim().max(80).optional().transform((v) => v || "main"),
  target_guest_id: optionalUuid,
  notes: optionalText,
  idempotency_key: idempotencyKey,
}).transform((value, ctx) => {
  const unit = value.unit_price_gross_cents ?? displayToCents(value.unit_price_display);
  if (unit === undefined || !Number.isFinite(unit)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Enter a valid gross unit price." });
    return z.NEVER;
  }
  return { ...value, unit_price_gross_cents: Math.round(unit), amount_cents: Math.round(unit * value.quantity) };
});

export const folioChargeFromProductSchema = z.object({
  reservation_id: uuid,
  product_id: uuid,
  quantity: z.coerce.number().positive().default(1),
  posting_date: z.string().trim().min(1),
  target_window: z.string().trim().max(80).optional().transform((v) => v || "main"),
  target_guest_id: optionalUuid,
  source: z.enum(["front_desk", "pos", "channel", "import"]).optional(),
  external_ref: z.string().trim().max(120).optional().transform((v) => v || null),
  idempotency_key: idempotencyKey,
});

export const folioCorrectionSchema = z.object({
  reservation_id: uuid,
  source_entry_id: optionalUuid,
  entry_type: z.enum(["refund", "discount"]),
  amount_cents: z.preprocess((v) => v || undefined, z.coerce.number().int().positive().optional()),
  amount_display: z.string().optional(),
  description: z.string().trim().min(1).max(300),
  posting_date: z.string().trim().min(1),
  target_window: z.string().trim().max(80).optional().transform((v) => v || "main"),
  target_guest_id: optionalUuid,
  notes: optionalText,
  reason: z.string().trim().min(3, "Enter a correction reason (at least 3 characters).").max(500),
  idempotency_key: idempotencyKey,
}).transform((value, ctx) => {
  const amount = value.amount_cents ?? displayToCents(value.amount_display);
  if (!amount || amount <= 0) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Enter a positive amount." });
    return z.NEVER;
  }
  return { ...value, amount_cents: amount };
});
