import deData from "./data/de.json";
import atData from "./data/at.json";
import trData from "./data/tr.json";

// Bundled GeoNames-derived postal datasets (offline). DE/AT rows are
// [zipcode, city, state]; TR rows are [province (il), district (ilçe), zipcode].
type EuRow = [zip: string, city: string, state: string];
type TrRow = [il: string, ilce: string, zip: string];

const de = deData as unknown as EuRow[];
const at = atData as unknown as EuRow[];
const tr = trData as unknown as TrRow[];

export type PostalMatch = { zip: string; city: string; state: string };
export type TrDistrict = { ilce: string; zip: string };

/** Search DE/AT data by postal code prefix or city substring. */
export function searchPostal(
  country: string,
  query: string,
  limit = 25,
): PostalMatch[] {
  const data = country === "AT" ? at : de;
  const term = query.trim().toLowerCase();
  if (!term) return [];
  const starts: PostalMatch[] = [];
  const contains: PostalMatch[] = [];
  for (const [zip, city, state] of data) {
    const lowerCity = city.toLowerCase();
    if (zip.startsWith(term) || lowerCity.startsWith(term)) {
      starts.push({ zip, city, state });
    } else if (lowerCity.includes(term)) {
      contains.push({ zip, city, state });
    }
    if (starts.length >= limit) break;
  }
  return [...starts, ...contains].slice(0, limit);
}

/** Turkish provinces (iller), sorted with Turkish locale. */
export function trProvinces(): string[] {
  return [...new Set(tr.map((row) => row[0]))].sort((a, b) =>
    a.localeCompare(b, "tr"),
  );
}

/** Districts (ilçeler) for a given province with their representative PLZ. */
export function trDistricts(province: string): TrDistrict[] {
  return tr
    .filter((row) => row[0] === province)
    .map((row) => ({ ilce: row[1], zip: row[2] }))
    .sort((a, b) => a.ilce.localeCompare(b.ilce, "tr"));
}
