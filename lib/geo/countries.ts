import { getCountryName, getCountryOptions } from "@/lib/countries";
import countriesData from "./data/countries.json";

export type Country = {
  /** ISO 3166-1 alpha-2 code. */
  code: string;
  /** English country name. */
  name: string;
  /** English demonym, e.g. "German". */
  nationality: string;
};

// Full ISO 3166 list (250 entries) with English names + nationalities,
// generated from the `world-countries` dataset. Used to recognise the
// English spelling of values stored before the forms saved ISO codes.
export const COUNTRIES = countriesData as Country[];

/** Countries that have a bundled offline city ↔ postal-code dataset. */
export const POSTAL_COUNTRY_CODES = ["DE", "AT", "TR"] as const;
export type PostalCountryCode = (typeof POSTAL_COUNTRY_CODES)[number];

export function isPostalCountry(code: string): code is PostalCountryCode {
  return (POSTAL_COUNTRY_CODES as readonly string[]).includes(code);
}

/** Resolve a stored free-text country value (name or code) to an ISO code. */
export function countryCodeFromValue(value: string | null | undefined): string {
  if (!value) return "";
  const v = value.trim();
  const upper = v.toUpperCase();
  const byCode = COUNTRIES.find((c) => c.code === upper);
  if (byCode) return byCode.code;
  const lower = v.toLowerCase();
  const byName = COUNTRIES.find(
    (c) => c.name.toLowerCase() === lower || c.nationality.toLowerCase() === lower,
  );
  if (byName) return byName.code;
  // Common localized aliases.
  const aliases: Record<string, string> = {
    deutschland: "DE",
    germany: "DE",
    österreich: "AT",
    oesterreich: "AT",
    austria: "AT",
    türkiye: "TR",
    turkiye: "TR",
    türkei: "TR",
    turkey: "TR",
    turkei: "TR",
  };
  return aliases[lower] ?? localizedNames().get(lower) ?? "";
}

let localized: Map<string, string> | null = null;
/** German, English and Turkish country names ("Italien", "İtalya") → code. */
function localizedNames(): Map<string, string> {
  if (!localized) {
    localized = new Map();
    for (const language of ["de", "en", "tr"])
      for (const [code] of getCountryOptions(language)) localized.set(getCountryName(code, language).toLowerCase(), code);
  }
  return localized;
}

/**
 * A stored country or nationality in the reader's language. Older records hold
 * "Austria" or "Austrian", newer ones "AT": all of them read "Österreich".
 * Text that is no known country is returned unchanged.
 */
export function countryLabel(value: string | null | undefined, language: string): string {
  const text = (value ?? "").trim();
  const code = countryCodeFromValue(text);
  if (!code) return text;
  const name = getCountryName(code, language);
  return name === code ? COUNTRIES.find((c) => c.code === code)?.name ?? text : name;
}
