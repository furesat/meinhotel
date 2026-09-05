import { z } from "zod";
import { parseMoneyDisplayToCents } from "@/lib/money/display";

export const uuid = z.string().uuid("Invalid record id.");
const optionalText = z.string().trim().optional().transform((value) => value || null);

export const invoiceItemKind = z.enum(["accommodation", "food", "extra", "city_tax"]);

// Drafts are created either from a reservation or standalone (reservation_id null).
// Operators always enter major currency units: 1 => 1.00, 1,20 => 1.20.
export const createInvoiceFromReservationSchema = z
  .object({
    reservation_id: uuid,
    manual_unit_price: z.string().optional(),
  })
  .transform((value) => ({
    reservation_id: value.reservation_id,
    manual_unit_price_cents: parseMoneyDisplayToCents(value.manual_unit_price) ?? null,
  }));

export const createStandaloneInvoiceSchema = z.object({
  bill_to_name: z.string().trim().min(1, "Recipient name is required.").max(200),
  bill_to_address: optionalText,
  bill_to_tax_id: optionalText,
});

export const updateRecipientSchema = z.object({
  invoice_id: uuid,
  bill_to_name: z.string().trim().min(1, "Recipient name is required.").max(200),
  bill_to_address: optionalText,
  bill_to_tax_id: optionalText,
  notes: optionalText,
});

// Storage stays integer cents. User-facing forms convert major units before this schema.
export const invoiceItemSchema = z.object({
  invoice_id: uuid,
  description: z.string().trim().min(1, "Description is required.").max(300),
  kind: invoiceItemKind,
  quantity: z.coerce.number().refine((n) => Number.isFinite(n) && n !== 0, "Quantity must be a non-zero number."),
  unit_price_gross_cents: z.coerce.number().int("Invalid amount.").refine((n) => Number.isFinite(n), "Invalid amount."),
  tax_rate_percent: z.coerce.number().min(0).max(100),
});

export const updateInvoiceItemSchema = invoiceItemSchema.extend({ item_id: uuid });
export const invoiceItemDeleteSchema = z.object({ invoice_id: uuid, item_id: uuid });

export const invoiceItemFromProductSchema = z.object({
  invoice_id: uuid,
  product_id: uuid,
  quantity: z.coerce.number().refine((n) => Number.isFinite(n) && n > 0, "Quantity must be a positive number."),
});

export const invoiceIdSchema = z.object({ invoice_id: uuid });
