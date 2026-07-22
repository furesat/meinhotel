import { z } from "zod";
import { idempotencyKey, displayToCents } from "@/lib/validations/folio";

// Quick Posting form validation. Two explicit modes:
//   • product — the client sends ONLY a product id + quantity. It CANNOT send a
//     price, tax rate, department or revenue code; those are resolved from the
//     product server-side. Any such field a caller injects is simply not part of
//     the schema and is dropped.
//   • manual  — the client sends a revenue code, an amount and a description.
//     Department and tax are resolved from the revenue code server-side.

const uuid = z.string().uuid("Geçersiz kayıt.");
const description = z.string().trim().max(300, "Açıklama en fazla 300 karakter olabilir.");

export const quickPostProductSchema = z.object({
  reservation_id: uuid,
  product_id: uuid,
  // Reject zero/negative quantities.
  quantity: z.coerce.number().positive("Adet sıfırdan büyük olmalıdır.").default(1),
  note: description.optional().transform((v) => v || null),
  idempotency_key: idempotencyKey,
});

export type QuickPostProductInput = z.infer<typeof quickPostProductSchema>;

export const quickPostManualSchema = z
  .object({
    reservation_id: uuid,
    revenue_code_id: uuid,
    // A display string ("120,00") OR raw cents; converted and validated as > 0.
    amount: z.string().trim().min(1, "Tutar girin."),
    description: description.min(1, "Açıklama girin."),
    idempotency_key: idempotencyKey,
  })
  .transform((value, ctx) => {
    const amountCents = displayToCents(value.amount);
    if (amountCents == null || !Number.isFinite(amountCents) || amountCents <= 0) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Sıfırdan büyük geçerli bir tutar girin.", path: ["amount"] });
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
