import { z } from "zod";

export const uuid = z.string().uuid("Invalid record id.");
const optionalText = z.string().trim().optional().transform((value) => value || null);

export const invoiceItemKind = z.enum(["accommodation", "food", "extra", "city_tax"]);

// Parse a localized money string ("150,00 €" / "150.00") into integer gross cents.
function displayToCents(value: unknown): number | null {
  if (typeof value !== "string" || value.trim() === "") return null;
  const normalized = value.replace(/[^\d,.-]/g, "").replace(/\.(?=\d{3}(\D|$))/g, "").replace(",", ".");
  const parsed = Number.parseFloat(normalized);
  return Number.isFinite(parsed) ? Math.round(parsed * 100) : null;
}

// Drafts are created either from a reservation or standalone (reservation_id null).
// An optional manual nightly gross price overrides the rate engine / category price.
export const createInvoiceFromReservationSchema = z
  .object({
    reservation_id: uuid,
    manual_unit_price: z.string().optional(),
  })
  .transform((value) => ({
    reservation_id: value.reservation_id,
    manual_unit_price_cents: displayToCents(value.manual_unit_price),
  }));

export const createStandaloneInvoiceSchema = z.object({
  bill_to_name: z.string().trim().min(1, "Recipient name is required.").max(200),
  bill_to_address: optionalText,
  bill_to_tax_id: optionalText,
});

// Recipient snapshot edits on a draft.
export const updateRecipientSchema = z.object({
  invoice_id: uuid,
  bill_to_name: z.string().trim().min(1, "Recipient name is required.").max(200),
  bill_to_address: optionalText,
  bill_to_tax_id: optionalText,
  notes: optionalText,
});

// A single draft line item. Quantity allows fractions (e.g. partial nights);
// prices are GROSS integer cents. The tax rate is a snapshot copied from the
// configurable tax_rates at the time the line is added/edited.
export const invoiceItemSchema = z.object({
  invoice_id: uuid,
  description: z.string().trim().min(1, "Description is required.").max(300),
  kind: invoiceItemKind,
  quantity: z.coerce.number().refine((n) => Number.isFinite(n) && n !== 0, "Quantity must be a non-zero number."),
  unit_price_gross_cents: z.coerce.number().int("Use whole cents.").refine((n) => Number.isFinite(n), "Invalid amount."),
  tax_rate_percent: z.coerce.number().min(0).max(100),
});

export const updateInvoiceItemSchema = invoiceItemSchema.extend({ item_id: uuid });

export const invoiceItemDeleteSchema = z.object({ invoice_id: uuid, item_id: uuid });

// Post a catalog product/service onto a draft invoice (folio).
export const invoiceItemFromProductSchema = z.object({
  invoice_id: uuid,
  product_id: uuid,
  quantity: z.coerce.number().refine((n) => Number.isFinite(n) && n > 0, "Quantity must be a positive number."),
});

export const invoiceIdSchema = z.object({ invoice_id: uuid });
