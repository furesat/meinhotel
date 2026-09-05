import { z } from "zod";
import { parseMoneyToCents } from "@/lib/invoices/money";

// A payment amount is always positive: charge vs refund carries the direction.
function displayToCents(value: unknown) {
  if (typeof value !== "string" || !/\d/.test(value)) return undefined;
  return parseMoneyToCents(value);
}

export const paymentSchema = z.object({
  reservation_id: z.string().uuid().optional().or(z.literal("")).transform((v) => v || null),
  invoice_id: z.string().uuid().optional().or(z.literal("")).transform((v) => v || null),
  type: z.enum(["charge", "refund"]),
  method: z.enum(["cash", "card", "bank_transfer", "online"]),
  amount_cents: z.preprocess((value) => value || undefined, z.coerce.number().int().positive().optional()),
  amount_display: z.string().optional(),
  reference: z.string().trim().max(160).optional().transform((v) => v || null),
  notes: z.string().trim().max(1000).optional().transform((v) => v || null),
}).transform((value, ctx) => {
  const amount_cents = value.amount_cents ?? displayToCents(value.amount_display);
  if (!amount_cents || amount_cents <= 0) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Enter a positive amount." });
    return z.NEVER;
  }
  return { ...value, amount_cents, amount_display: undefined };
}).refine((v) => v.reservation_id || v.invoice_id, "Link a reservation or invoice.");
