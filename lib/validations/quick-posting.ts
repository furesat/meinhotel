import { z } from "zod";
import { displayToCents } from "@/lib/validations/folio";
import { MAX_AMOUNT_CENTS, MAX_QUANTITY } from "@/lib/pos/quick-posting";

// Quick Posting form validation. Two explicit modes:
//   • product — the client sends ONLY a product id + quantity. It CANNOT send a
//     price, tax rate, department, revenue code or note; those are resolved from
//     the product server-side (and create_product_folio_charge stores no note).
//   • manual  — the client sends a revenue code, an amount and a description.
//     Department and tax are resolved from the revenue code server-side.
//
// Messages are STABLE ERROR CODES, not language strings — the caller maps them
// to the TR/DE/EN Quick Posting dictionary. Never surface a Zod message directly.

// The type-level message (missing / wrong type) carries the SAME code as the
// format check, so an absent field still maps to a localized message — never a
// default Zod string.
const uuidReservation = z.string({ message: "reservation_invalid" }).uuid("reservation_invalid");
const uuidProduct = z.string({ message: "product_invalid" }).uuid("product_invalid");
const uuidRevenue = z.string({ message: "revenue_code_invalid" }).uuid("revenue_code_invalid");

// 8–200 chars, [A-Za-z0-9:_.-] — mirrors the DB validator pms_valid_idem_token.
const idempotencyKey = z
  .string({ message: "idempotency_key_invalid" })
  .trim()
  .min(8, "idempotency_key_invalid")
  .max(200, "idempotency_key_invalid")
  .regex(/^[A-Za-z0-9:_.-]+$/, "idempotency_key_invalid");

const quantity = z.coerce
  .number({ message: "quantity_invalid" })
  .finite("quantity_invalid")
  .positive("quantity_invalid")
  .max(MAX_QUANTITY, "quantity_invalid")
  .default(1);

export const quickPostProductSchema = z.object({
  reservation_id: uuidReservation,
  product_id: uuidProduct,
  quantity,
  idempotency_key: idempotencyKey,
});

export type QuickPostProductInput = z.infer<typeof quickPostProductSchema>;

export const quickPostManualSchema = z
  .object({
    reservation_id: uuidReservation,
    revenue_code_id: uuidRevenue,
    // A display string ("120,00") OR raw cents; converted and bounds-checked.
    amount: z.string({ message: "amount_invalid" }).trim().min(1, "amount_invalid"),
    description: z.string({ message: "description_required" }).trim().min(1, "description_required").max(300, "description_required"),
    idempotency_key: idempotencyKey,
  })
  .transform((value, ctx) => {
    const amountCents = displayToCents(value.amount);
    if (amountCents == null || !Number.isInteger(amountCents) || amountCents <= 0 || amountCents > MAX_AMOUNT_CENTS) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "amount_invalid", path: ["amount"] });
      return z.NEVER;
    }
    return {
      reservation_id: value.reservation_id,
      revenue_code_id: value.revenue_code_id,
      amount_cents: amountCents,
      description: value.description,
      idempotency_key: value.idempotency_key,
    };
  });

export type QuickPostManualInput = z.infer<typeof quickPostManualSchema>;
