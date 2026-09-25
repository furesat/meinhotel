// City / tourist tax (Ortstaxe, Nächtigungsabgabe, Tourismusabgabe).
//
// Austrian municipalities charge it in one of two ways:
//   - per person and night, a fixed amount (most Bundesländer; children below
//     an age set by the state law are exempt), sometimes capped at a number of
//     nights per stay;
//   - as a percentage of the net accommodation price (Vienna: 3.2 % of the
//     Beherbergungsentgelt without VAT).
// The tax is not part of the accommodation price and carries no VAT, so it is
// billed on its own line. This module only computes; callers post / invoice.

export const CITY_TAX_MODES = ["per_person_night", "percent_of_accommodation"] as const;
export type CityTaxMode = (typeof CITY_TAX_MODES)[number];

export type CityTaxPolicy = {
  mode: CityTaxMode;
  /** Fixed amount per liable person and night (per_person_night). */
  unitCents: number;
  /** Percent of the net accommodation price (percent_of_accommodation). */
  percent: number;
  /** Children on the booking are exempt (state law exemption age). */
  childrenExempt: boolean;
  /** Nights charged per stay at most (0 = no cap). */
  maxNights: number;
};

export const DEFAULT_CITY_TAX_POLICY: CityTaxPolicy = {
  mode: "per_person_night",
  unitCents: 0,
  percent: 0,
  childrenExempt: true,
  maxNights: 0,
};

function asObject(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function num(value: unknown, fallback: number): number {
  const n = typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value) : NaN;
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

/**
 * Policy from the hotel row: the historical `city_tax_cents` column keeps the
 * per-person-night amount; `settings.cityTax` carries mode / percent /
 * exemption / cap.
 */
export function readCityTaxPolicy(hotel: { city_tax_cents?: number | null; settings?: unknown }): CityTaxPolicy {
  const cfg = asObject(asObject(hotel.settings).cityTax);
  const mode = (CITY_TAX_MODES as readonly string[]).includes(cfg.mode as string) ? (cfg.mode as CityTaxMode) : "per_person_night";
  return {
    mode,
    unitCents: Math.round(num(hotel.city_tax_cents, 0)),
    percent: Math.min(num(cfg.percent, 0), 100),
    childrenExempt: cfg.childrenExempt !== false,
    maxNights: Math.floor(num(cfg.maxNights, 0)),
  };
}

export type CityTaxInput = {
  adults: number;
  children: number;
  nights: number;
  /** Net accommodation (without VAT) of the stay — percent mode only. */
  accommodationNetCents?: number;
};

export type CityTaxLine = {
  /** Invoice quantity (liable person-nights, or 1 for percent mode). */
  quantity: number;
  unitCents: number;
  totalCents: number;
  liablePersons: number;
  chargedNights: number;
};

/** The city-tax line for a stay, or null when nothing is due. */
export function computeCityTax(policy: CityTaxPolicy, input: CityTaxInput): CityTaxLine | null {
  const nights = Math.max(0, Math.floor(input.nights));
  const chargedNights = policy.maxNights > 0 ? Math.min(nights, policy.maxNights) : nights;
  const liablePersons = Math.max(0, Math.floor(input.adults)) + (policy.childrenExempt ? 0 : Math.max(0, Math.floor(input.children)));
  if (!chargedNights) return null;

  if (policy.mode === "percent_of_accommodation") {
    const base = Math.max(0, Math.round(input.accommodationNetCents ?? 0));
    // A capped stay is taxed on the capped share of the nights.
    const taxable = nights > 0 ? Math.round((base * chargedNights) / nights) : 0;
    const total = Math.round((taxable * policy.percent) / 100);
    return total > 0 ? { quantity: 1, unitCents: total, totalCents: total, liablePersons, chargedNights } : null;
  }

  if (policy.unitCents <= 0 || liablePersons <= 0) return null;
  const quantity = liablePersons * chargedNights;
  return { quantity, unitCents: policy.unitCents, totalCents: quantity * policy.unitCents, liablePersons, chargedNights };
}

/** City-tax settings an Objekt (Ferienwohnung) may carry for its own municipality. */
export type PropertyCityTax = {
  city_tax_cents?: number | null;
  city_tax_mode?: string | null;
  city_tax_percent?: number | string | null;
};

/**
 * The policy for a stay in an Objekt: apartments in another municipality pay
 * that municipality's Ortstaxe. An Objekt without its own amount / percent
 * keeps the hotel policy; exemptions and the night cap stay the hotel's.
 */
export function applyPropertyCityTax(hotelPolicy: CityTaxPolicy, property: PropertyCityTax | null | undefined): CityTaxPolicy {
  if (!property) return hotelPolicy;
  const percent = num(property.city_tax_percent, NaN);
  if (property.city_tax_mode === "percent_of_accommodation" && Number.isFinite(percent)) {
    return { ...hotelPolicy, mode: "percent_of_accommodation", percent: Math.min(percent, 100), unitCents: 0 };
  }
  const unit = num(property.city_tax_cents, NaN);
  if (Number.isFinite(unit)) return { ...hotelPolicy, mode: "per_person_night", unitCents: Math.round(unit), percent: 0 };
  return hotelPolicy;
}
