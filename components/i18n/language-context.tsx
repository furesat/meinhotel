"use client";

// The active application language, provided once at the app shell so any client
// surface (reference fields, contextual editors) can localize without
// prop-drilling — the same pattern as CurrentRoleProvider for the role. The
// value is server-resolved from the language cookie; an unknown value falls back
// to German (the dictionary source of truth).

import { createContext, useContext } from "react";
import type { AppLanguage } from "@/lib/i18n";

const LanguageContext = createContext<AppLanguage>("de");

export function LanguageProvider({
  language,
  children,
}: {
  language: AppLanguage;
  children: React.ReactNode;
}) {
  return <LanguageContext.Provider value={language}>{children}</LanguageContext.Provider>;
}

/** The current application language (de/tr/en), defaulting to "de". */
export function useAppLanguage(): AppLanguage {
  return useContext(LanguageContext);
}
