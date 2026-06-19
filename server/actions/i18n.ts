"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { languageCookie, languages, type AppLanguage } from "@/lib/i18n";

export async function setLanguageAction(formData: FormData) {
  const language = String(formData.get("language") ?? "de") as AppLanguage;
  const nextLanguage = languages.includes(language) ? language : "de";
  const store = await cookies();
  store.set(languageCookie, nextLanguage, { path: "/", sameSite: "lax", maxAge: 60 * 60 * 24 * 365 });
  revalidatePath("/", "layout");
}
