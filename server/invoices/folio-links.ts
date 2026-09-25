/* eslint-disable @typescript-eslint/no-explicit-any */
import { takenFolioEntryIds } from "@/lib/invoices/folio-extras";

/**
 * Folio entries billed line-for-line by an ISSUED invoice of these invoices
 * (invoice_items.folio_entry_id). Empty when the column does not exist yet.
 */
export async function loadInvoicedFolioEntryIds(
  supabase: unknown,
  hotelId: string,
  invoices: readonly { id: string; type?: string | null; status?: string | null }[],
): Promise<Set<string>> {
  const issued = invoices.filter((i) => (i.type ?? "invoice") === "invoice" && i.status === "issued");
  if (!issued.length) return new Set();
  const { data, error } = await ((supabase as any).from("invoice_items" as never) as any)
    .select("invoice_id, folio_entry_id")
    .eq("hotel_id", hotelId)
    .in("invoice_id", issued.map((i) => i.id))
    .not("folio_entry_id", "is", null);
  if (error) return new Set();
  return takenFolioEntryIds(issued, data ?? [], ["issued"]);
}
