"use client";

import { setLanguageAction } from "@/server/actions/i18n";
import type { AppLanguage } from "@/lib/i18n";

export function LanguageSwitcher({ language, label }: { language: AppLanguage; label: string }) {
  return <form action={setLanguageAction} className="px-5 py-3 text-xs text-muted-foreground">
    <label htmlFor="app-language" className="mb-1 block font-medium text-foreground">{label}</label>
    <select id="app-language" name="language" defaultValue={language} className="h-9 w-full rounded-xl border bg-white px-3 text-sm" onChange={(event) => event.currentTarget.form?.requestSubmit()}>
      <option value="de">Deutsch</option>
      <option value="tr">Türkçe</option>
      <option value="en">English</option>
    </select>
  </form>;
}
