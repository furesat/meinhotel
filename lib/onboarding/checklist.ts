import { readCityTaxPolicy } from "@/lib/city-tax/city-tax";

// What a hotel still has to enter before it can work with real guests. Pure:
// the dashboard loads the counts, this decides what is open.

export type SetupStepKey = "invoiceData" | "rooms" | "prices" | "foodTax" | "cityTax";

export type SetupStep = { key: SetupStepKey; done: boolean; href: string };

export type SetupInput = {
  hotel: {
    country?: string | null;
    tax_id?: string | null;
    legal_name?: string | null;
    address_street?: string | null;
    address_city?: string | null;
    legal_address?: string | null;
    city_tax_cents?: number | null;
    settings?: unknown;
  };
  roomCount: number;
  futureRateCount: number;
  /** Active tax rates of kind "food"; null when they could not be read. */
  foodTaxPercents: number[] | null;
};

const filled = (value: string | null | undefined) => Boolean(value?.trim());
const isAustria = (country: string | null | undefined) => /^(at|aut|austria|österreich|avusturya)$/i.test((country ?? "").trim());

/** Restaurant food in Austria: 10 % (§ 10 Abs. 2 UStG). */
export const AUSTRIAN_FOOD_TAX_PERCENT = 10;

export function setupSteps(input: SetupInput): SetupStep[] {
  const { hotel } = input;
  const steps: SetupStep[] = [
    {
      key: "invoiceData",
      done: filled(hotel.tax_id) && filled(hotel.legal_name) && (filled(hotel.legal_address) || (filled(hotel.address_street) && filled(hotel.address_city))),
      href: "/settings?section=billing",
    },
    { key: "rooms", done: input.roomCount > 0, href: "/settings?section=rooms" },
    { key: "prices", done: input.futureRateCount > 0, href: "/dashboard/rates/calendar" },
  ];
  if (isAustria(hotel.country)) {
    const policy = readCityTaxPolicy(hotel);
    steps.push({
      key: "cityTax",
      done: policy.mode === "percent_of_accommodation" ? policy.percent > 0 : policy.unitCents > 0,
      href: "/settings?section=billing",
    });
    // Only shown when it needs a look: an old template carried 13 %.
    if (input.foodTaxPercents?.some((percent) => percent !== AUSTRIAN_FOOD_TAX_PERCENT)) {
      steps.push({ key: "foodTax", done: false, href: "/settings?section=billing" });
    }
  }
  return steps;
}

export function setupProgress(steps: SetupStep[]): { done: number; total: number; complete: boolean } {
  const done = steps.filter((step) => step.done).length;
  return { done, total: steps.length, complete: done === steps.length };
}
