// ISO 3166-1 alpha-2 country codes. Names are not hardcoded: they come from
// Intl.DisplayNames in the active app language, so the full list stays small
// and localized automatically. Server-side use only (server components /
// actions) — client-side Intl output can differ per browser and would break
// hydration.

export const ISO_COUNTRY_CODES = [
  "AD", "AE", "AF", "AG", "AI", "AL", "AM", "AO", "AR", "AT", "AU", "AW", "AZ",
  "BA", "BB", "BD", "BE", "BF", "BG", "BH", "BI", "BJ", "BM", "BN", "BO", "BR",
  "BS", "BT", "BW", "BY", "BZ", "CA", "CD", "CF", "CG", "CH", "CI", "CL", "CM",
  "CN", "CO", "CR", "CU", "CV", "CY", "CZ", "DE", "DJ", "DK", "DM", "DO", "DZ",
  "EC", "EE", "EG", "ER", "ES", "ET", "FI", "FJ", "FM", "FR", "GA", "GB", "GD",
  "GE", "GH", "GI", "GM", "GN", "GQ", "GR", "GT", "GW", "GY", "HK", "HN", "HR",
  "HT", "HU", "ID", "IE", "IL", "IN", "IQ", "IR", "IS", "IT", "JM", "JO", "JP",
  "KE", "KG", "KH", "KI", "KM", "KN", "KP", "KR", "KW", "KY", "KZ", "LA", "LB",
  "LC", "LI", "LK", "LR", "LS", "LT", "LU", "LV", "LY", "MA", "MC", "MD", "ME",
  "MG", "MH", "MK", "ML", "MM", "MN", "MO", "MR", "MT", "MU", "MV", "MW", "MX",
  "MY", "MZ", "NA", "NE", "NG", "NI", "NL", "NO", "NP", "NR", "NZ", "OM", "PA",
  "PE", "PG", "PH", "PK", "PL", "PR", "PT", "PW", "PY", "QA", "RO", "RS", "RU",
  "RW", "SA", "SB", "SC", "SD", "SE", "SG", "SI", "SK", "SL", "SM", "SN", "SO",
  "SR", "SS", "ST", "SV", "SY", "SZ", "TD", "TG", "TH", "TJ", "TL", "TM", "TN",
  "TO", "TR", "TT", "TV", "TW", "TZ", "UA", "UG", "US", "UY", "UZ", "VA", "VC",
  "VE", "VN", "VU", "WS", "XK", "YE", "ZA", "ZM", "ZW",
] as const;

export type CountryCode = (typeof ISO_COUNTRY_CODES)[number];

const INTL_LOCALE: Record<string, string> = { de: "de", en: "en", tr: "tr" };

/** Localized [code, name] pairs sorted by display name for <select> options. */
export function getCountryOptions(language: string): [string, string][] {
  const locale = INTL_LOCALE[language] ?? "de";
  let names: Intl.DisplayNames | null = null;
  try {
    names = new Intl.DisplayNames([locale], { type: "region" });
  } catch {
    names = null;
  }
  return ISO_COUNTRY_CODES.map((code): [string, string] => {
    let label: string = code;
    try {
      label = names?.of(code) ?? code;
    } catch {
      label = code;
    }
    return [code, label === code ? code : `${label} (${code})`];
  }).sort((a, b) => a[1].localeCompare(b[1], locale));
}
