export const AUTO_LANGUAGE_VALUES = ["de", "tr", "en"] as const;
export type DetectedLanguage = (typeof AUTO_LANGUAGE_VALUES)[number];

type LanguageDetectionInput = {
  persistedLanguage?: string | null;
  acceptLanguage?: string | null;
  country?: string | null;
  city?: string | null;
};

const GERMAN_COUNTRIES = new Set([
  "DE",
  "AT",
  "CH",
  "LI",
  "GERMANY",
  "DEUTSCHLAND",
  "AUSTRIA",
  "ÖSTERREICH",
  "OSTERREICH",
  "SWITZERLAND",
  "SCHWEIZ",
  "SUISSE",
  "SVIZZERA",
  "LIECHTENSTEIN",
]);

const TURKISH_COUNTRIES = new Set([
  "TR",
  "TURKEY",
  "TÜRKIYE",
  "TURKIYE",
  "KKTC",
  "TRNC",
  "NCTR",
  "CY-N",
  "NORTHERN CYPRUS",
  "NORTH CYPRUS",
]);

const NORTH_CYPRUS_CITIES = new Set([
  "KYRENIA",
  "GIRNE",
  "FAMAGUSTA",
  "MAGUSA",
  "GAZIMAGUSA",
  "MORPHOU",
  "GUZELYURT",
  "TRIKOMO",
  "ISKELE",
  "LEFKE",
  "NORTH NICOSIA",
]);

function normalizeGeoValue(value?: string | null): string {
  if (!value) return "";
  let decoded = value;
  try {
    decoded = decodeURIComponent(value.replace(/\+/g, " "));
  } catch {
    // Keep the raw provider value if it is not URI encoded.
  }
  return decoded
    .trim()
    .toLocaleUpperCase("en-US")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

function preferredBrowserLanguage(acceptLanguage?: string | null): string | null {
  if (!acceptLanguage) return null;

  const preferences = acceptLanguage
    .split(",")
    .map((entry, index) => {
      const [tagPart, ...params] = entry.trim().split(";");
      const tag = tagPart?.trim().toLowerCase() ?? "";
      const qParam = params.find((param) => param.trim().startsWith("q="));
      const parsedQ = qParam ? Number.parseFloat(qParam.trim().slice(2)) : 1;
      return {
        tag,
        q: Number.isFinite(parsedQ) ? parsedQ : 0,
        index,
      };
    })
    .filter((entry) => entry.tag && entry.tag !== "*")
    .sort((a, b) => b.q - a.q || a.index - b.index);

  return preferences[0]?.tag ?? null;
}

function isNorthCyprus(country: string, city: string): boolean {
  if (TURKISH_COUNTRIES.has(country)) return true;
  return country === "CY" && NORTH_CYPRUS_CITIES.has(city);
}

export function resolveAppLanguage({
  persistedLanguage,
  acceptLanguage,
  country,
  city,
}: LanguageDetectionInput): DetectedLanguage {
  if (AUTO_LANGUAGE_VALUES.includes(persistedLanguage as DetectedLanguage)) {
    return persistedLanguage as DetectedLanguage;
  }

  // The visitor's own device/browser preference is more personal than IP
  // geolocation, so it wins when the primary language is German or Turkish.
  const browserLanguage = preferredBrowserLanguage(acceptLanguage);
  if (browserLanguage?.startsWith("de")) return "de";
  if (browserLanguage?.startsWith("tr")) return "tr";

  const normalizedCountry = normalizeGeoValue(country);
  const normalizedCity = normalizeGeoValue(city);

  if (GERMAN_COUNTRIES.has(normalizedCountry)) return "de";
  if (isNorthCyprus(normalizedCountry, normalizedCity)) return "tr";

  return "en";
}
