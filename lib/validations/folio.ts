import { z } from "zod";

const uuid = z.string().uuid("Invalid record id.");
const optionalUuid = z.string().uuid().optional().or(z.literal("")).transform((v) => v || null);
const optionalText = z.string().trim().max(1000).optional().transform((v) => v || null);

// A stable per-operation idempotency token: created ONCE when the form/dialog is
// initialized and reused for every retry of the same operation (never a fresh
// UUID per submit). Format/length mirror the database validator so a malformed
// token fails fast on both sides.
export const idempotencyKey = z
  .string()
  .trim()
  .min(8, "A valid operation token is required.")
  .max(200)
  .regex(/^[A-Za-z0-9:_.-]+$/, "A valid operation token is required.");

// Exported so the optimistic folio preview can show the same amount the server
// will parse; the server-side schema below stays the source of truth.
export function displayToCents(value: unknown) {
  if (typeof value !== "string") return undefined;
  const normalized = value.replace(/[^\d,.-]/g, "").replace(/\.(?=\d{3}(\D|$))/g, "").replace(",", ".");
  const parsed = Number.parseFloat(normalized);
  return Number.isFinite(parsed) ? Math.round(parsed * 100) : undefined;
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
  // POS-ready seam: origin of the sale ('front_desk' by default, 'pos' for a
  // bar/restaurant terminal) and the external check/ticket reference.
  source: z.enum(["front_desk", "pos", "channel", "import"]).optional(),
  external_ref: z.string().trim().max(120).optional().transform((v) => v || null),
  idempotency_key: idempotencyKey,
});

export const folioCorrectionSchema = z.object({
  reservation_id: uuid,
  source_entry_id: optionalUuid,
  // Corrections are CREDITING operations only. A transfer/split is a separate,
  // balanced money movement (transfer_folio_amount) — never a one-sided
  // positive correction — so it is intentionally NOT accepted here.
  entry_type: z.enum(["refund", "discount"]),
  amount_cents: z.preprocess((v) => v || undefined, z.coerce.number().int().positive().optional()),
  amount_display: z.string().optional(),
  description: z.string().trim().min(1).max(300),
  posting_date: z.string().trim().min(1),
  target_window: z.string().trim().max(80).optional().transform((v) => v || "main"),
  target_guest_id: optionalUuid,
  notes: optionalText,
  // A correction MUST carry an explicit, human-entered reason (no synthesized
  // default). Whitespace is trimmed and whitespace-only values are rejected.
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
