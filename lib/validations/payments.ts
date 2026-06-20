import { z } from "zod";

function displayToCents(value: unknown) {
  if (typeof value !== "string") return undefined;
  const normalized = value.replace(/[^\d,.-]/g, "").replace(/\.(?=\d{3}(\D|$))/g, "").replace(",", ".");
  const parsed = Number.parseFloat(normalized);
  return Number.isFinite(parsed) ? Math.round(Math.abs(parsed) * 100) : undefined;
}

export const paymentSchema = z.object({
  reservation_id: z.string().uuid().optional().or(z.literal("")).transform((v) => v || null),
  invoice_id: z.string().uuid().optional().or(z.literal("")).transform((v) => v || null),
  type: z.enum(["charge", "refund"]),
  method: z.enum(["cash", "card", "bank_transfer", "online"]),
  amount_cents: z.preprocess((value) => value || undefined, z.coerce.number().int().positive().optional()),
  amount_display: z.string().optional(),
  currency: z.string().regex(/^[A-Z]{3}$/),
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
