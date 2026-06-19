"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { createHotelSchema } from "@/lib/validations/hotel";

function field(formData: FormData, key: string) {
  const value = formData.get(key);
  return typeof value === "string" ? value : "";
}

function settingsError(message: string): never {
  redirect(`/settings?error=${encodeURIComponent(message)}`);
}

export async function createHotelAction(formData: FormData) {
  const user = await requireUser();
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

  const { data: hotel, error: hotelError } = await supabase
    .from("hotels")
    .insert(parsed.data)
    .select("id")
    .single();

  if (hotelError || !hotel) {
    settingsError(hotelError?.message ?? "Hotel could not be created.");
  }

  const { error: memberError } = await supabase.from("hotel_members").insert({
    hotel_id: hotel.id,
    user_id: user.id,
    role: "owner",
  });

  if (memberError) {
    settingsError(memberError.message);
  }

  revalidatePath("/", "layout");
  redirect("/dashboard");
}
