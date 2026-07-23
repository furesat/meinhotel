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

// Atomic catalog product-item batch (add_pos_product_items). Client supplies
// ONLY product identity + quantity; every accounting value is server-derived.
// Messages are stable ERROR CODES (never language strings) — see
// lib/pos/atomic-product-items.ts for their TR/DE/EN resolution.
export const addPosProductItemsSchema = z.object({
  check_id: z.string({ message: "check_invalid" }).uuid("check_invalid"),
  items: z
    .array(
      z.object({
        product_id: z.string({ message: "product_invalid" }).uuid("product_invalid"),
        quantity: z.coerce
          .number({ message: "quantity_invalid" })
          .finite("quantity_invalid")
          .positive("quantity_invalid")
          .max(100000, "quantity_invalid"),
      }),
      { message: "item_malformed" },
    )
    .min(1, "items_empty")
    .max(100, "too_many_lines"),
  idempotency_key: z
    .string({ message: "idempotency_key_invalid" })
    .trim()
    .min(8, "idempotency_key_invalid")
    .max(200, "idempotency_key_invalid")
    .regex(/^[A-Za-z0-9:_.-]+$/, "idempotency_key_invalid"),
});

// Atomic COMPLETE-BASKET save (save_pos_basket). ONE call commits the whole
// basket — catalog lines, price-overridden catalog lines, arbitrary manual lines
// (routed through a revenue code), item notes and an order-level check note —
// all-or-nothing. Messages are stable ERROR CODES (never language strings); see
// lib/pos/atomic-basket.ts for TR/DE/EN.
//
// Every accounting value the CLIENT cannot be trusted with is server-derived by
// the RPC: catalog/override price-tax-department-revenue-code from the product
// (a `catalog_override` overrides ONLY the unit price), and a manual line's tax
// and department FROM the selected revenue code — never a raw client percentage.
const basketIdempotencyKey = z
  .string({ message: "idempotency_key_invalid" })
  .trim()
  .min(8, "idempotency_key_invalid")
  .max(200, "idempotency_key_invalid")
  .regex(/^[A-Za-z0-9:_.-]+$/, "idempotency_key_invalid");

const basketQuantity = z.coerce
  .number({ message: "quantity_invalid" })
  .finite("quantity_invalid")
  .positive("quantity_invalid")
  .max(100000, "quantity_invalid");

const catalogBasketLine = z.object({
  kind: z.literal("catalog"),
  product_id: z.string({ message: "product_invalid" }).uuid("product_invalid"),
  quantity: basketQuantity,
  note: z.string().trim().max(300, "note_too_long").optional(),
});

// Real catalog product with an owner/manager-overridden unit price. Only the
// price is client-supplied; the RPC keeps product identity and derives the rest.
const catalogOverrideBasketLine = z.object({
  kind: z.literal("catalog_override"),
  product_id: z.string({ message: "product_invalid" }).uuid("product_invalid"),
  quantity: basketQuantity,
  unit_price_gross_cents: z.coerce
    .number({ message: "override_price_invalid" })
    .int("override_price_invalid")
    .positive("override_price_invalid")
    .max(1000000000, "override_price_invalid"),
  note: z.string().trim().max(300, "note_too_long").optional(),
});

// Arbitrary (non-catalog) product: description + price + a REQUIRED revenue code.
// Tax/department are derived from that revenue code — the client sends neither.
const manualBasketLine = z.object({
  kind: z.literal("manual"),
  description: z.string({ message: "manual_malformed" }).trim().min(1, "manual_malformed").max(300, "manual_malformed"),
  quantity: basketQuantity,
  unit_price_gross_cents: z.coerce
    .number({ message: "manual_price_invalid" })
    .int("manual_price_invalid")
    .positive("manual_price_invalid")
    .max(1000000000, "manual_price_invalid"),
  revenue_code_id: z.string({ message: "manual_revenue_required" }).uuid("manual_revenue_code_invalid"),
  note: z.string().trim().max(300, "note_too_long").optional(),
});

const noteBasketLine = z.object({
  kind: z.literal("note"),
  description: z.string({ message: "note_too_long" }).trim().min(1, "item_malformed").max(500, "note_too_long"),
});

export const savePosBasketSchema = z.object({
  check_id: z.string({ message: "check_invalid" }).uuid("check_invalid"),
  lines: z
    .array(
      z.discriminatedUnion("kind", [catalogBasketLine, catalogOverrideBasketLine, manualBasketLine, noteBasketLine], { message: "item_malformed" }),
      { message: "item_malformed" },
    )
    .min(1, "items_empty")
    .max(200, "too_many_lines"),
  idempotency_key: basketIdempotencyKey,
});

export type SavePosBasketInput = z.infer<typeof savePosBasketSchema>;
export type SavePosBasketLine = SavePosBasketInput["lines"][number];
