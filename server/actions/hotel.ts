"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { createHotelSchema } from "@/lib/validations/hotel";
import { seedHotelDefaults } from "@/server/seed-hotel-defaults";

function field(formData: FormData, key: string) {
  const value = formData.get(key);
  return typeof value === "string" ? value : "";
}

function settingsError(message: string): never {
  redirect(`/settings?error=${encodeURIComponent(message)}`);
}

export async function createHotelAction(formData: FormData) {
  await requireUser();
  const supabase = await createClient();

  const parsed = createHotelSchema.safeParse({
    name: field(formData, "name"),
    country: field(formData, "country") || null,
    timezone: field(formData, "timezone"),
    currency: field(formData, "currency") || "EUR",
    legal_name: field(formData, "legal_name"),
    legal_address: field(formData, "legal_address"),
    tax_id: field(formData, "tax_id"),
    iban: field(formData, "iban"),
    bic: field(formData, "bic"),
    invoice_footer: field(formData, "invoice_footer"),
  });

  if (!parsed.success) {
    settingsError(parsed.error.issues[0]?.message ?? "Invalid hotel data.");
  }

  const { data: hotelId, error } = await supabase.rpc("create_hotel_with_owner", {
    hotel_name: parsed.data.name,
    hotel_country: parsed.data.country ?? null,
    hotel_timezone: parsed.data.timezone,
    hotel_currency: parsed.data.currency,
    hotel_legal_name: parsed.data.legal_name ?? null,
    hotel_legal_address: parsed.data.legal_address ?? null,
    hotel_tax_id: parsed.data.tax_id ?? null,
    hotel_iban: parsed.data.iban ?? null,
    hotel_bic: parsed.data.bic ?? null,
    hotel_invoice_footer: parsed.data.invoice_footer ?? null,
  });

  if (error) {
    settingsError(error.message);
  }

  if (!hotelId) {
    settingsError("Hotel creation did not return an id.");
  }

  // Seed the country default pack (Austria for AT) so the property is
  // operational immediately with linked taxes, departments and revenue codes.
  await seedHotelDefaults(supabase, hotelId as string, parsed.data.currency, parsed.data.country);

  revalidatePath("/", "layout");
  redirect("/dashboard");
}
