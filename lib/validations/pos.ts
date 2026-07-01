import { z } from "zod";

const uuid = z.string().uuid("Invalid record id.");
const optionalUuid = z.string().uuid().optional().or(z.literal("")).transform((v) => v || null);
const optionalText = z.string().trim().max(300).optional().transform((v) => v || null);
const checkbox = z.union([z.literal("on"), z.literal("true"), z.literal("1"), z.literal(""), z.boolean()]).optional().transform((v) => v === "on" || v === "true" || v === "1" || v === true);
const code = z.string().trim().min(1, "Code is required.").max(40).transform((v) => v.toUpperCase());

function displayToCents(value: unknown): number | null {
  if (typeof value !== "string" || value.trim() === "") return null;
  const normalized = value.replace(/[^\d,.-]/g, "").replace(/\.(?=\d{3}(\D|$))/g, "").replace(",", ".");
  const parsed = Number.parseFloat(normalized);
  return Number.isFinite(parsed) ? Math.round(parsed * 100) : null;
}

export const posOutletSchema = z.object({
  hotel_id: uuid,
  code,
  name: z.string().trim().min(1, "Name is required.").max(120),
  default_department_id: optionalUuid,
  default_revenue_code_id: optionalUuid,
  active: checkbox,
});
export const updatePosOutletSchema = posOutletSchema.extend({ id: uuid });

export const openPosCheckSchema = z.object({
  outlet_id: uuid,
  reservation_id: optionalUuid,
  table_label: optionalText,
});

export const posCheckIdSchema = z.object({ check_id: uuid });

export const addPosItemFromProductSchema = z.object({
  check_id: uuid,
  product_id: uuid,
  quantity: z.coerce.number().positive().default(1),
});

export const addPosItemManualSchema = z
  .object({
    check_id: uuid,
    description: z.string().trim().min(1, "Description is required.").max(300),
    quantity: z.coerce.number().positive().default(1),
    unit_price: z.string().optional(),
    tax_rate_percent: z.coerce.number().min(0).max(100).default(0),
  })
  .transform((value, ctx) => {
    const unit = displayToCents(value.unit_price);
    if (unit == null) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Enter a valid price." });
      return z.NEVER;
    }
    return { check_id: value.check_id, description: value.description, quantity: value.quantity, unit_price_gross_cents: unit, tax_rate_percent: value.tax_rate_percent };
  });

export const posItemIdSchema = z.object({ item_id: uuid });

export const updatePosItemQuantitySchema = z.object({
  check_id: uuid,
  item_id: uuid,
  quantity: z.coerce.number().positive(),
});

export const settlePosCheckSchema = z.object({
  check_id: uuid,
  method: z.enum(["room", "cash", "card"]),
  reservation_id: optionalUuid,
});
