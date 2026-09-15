// Bookable extras (breakfast, parking, transfer, late check-out, spa …).
//
// The hotel configures them in public.website_extras; the pricing MODE decides
// how a quantity becomes money. Every amount the guest sees — and every amount
// that is stored — is computed here on the server from the hotel's configured
// price; the browser only ever sends the extra's id and a quantity.

import { pickLocalized, type LocalizedText, type WebsiteLocale } from "@/lib/website/locale";

export const EXTRA_PRICING_MODES = [
  "per_stay",
  "per_night",
  "per_person",
  "per_person_night",
  "per_room",
  "per_room_night",
] as const;

export type ExtraPricingMode = (typeof EXTRA_PRICING_MODES)[number];

export type WebsiteExtraRow = {
  id: string;
  code: string;
  name?: unknown;
  description?: unknown;
  pricing_mode?: string | null;
  price_cents?: number | null;
  currency?: string | null;
  max_quantity?: number | null;
  image_url?: string | null;
  sort_order?: number | null;
  active?: boolean | null;
};

export type WebsiteExtra = {
  id: string;
  code: string;
  name: string;
  description: string;
  pricingMode: ExtraPricingMode;
  priceCents: number;
  currency: string | null;
  maxQuantity: number;
  imageUrl: string | null;
};

export type ExtraSelection = { extraId: string; quantity: number };

export type ExtraLine = {
  extraId: string;
  code: string;
  label: string;
  pricingMode: ExtraPricingMode;
  quantity: number;
  unitPriceCents: number;
  totalCents: number;
};

export type ExtraContext = { nights: number; adults: number; children: number; rooms: number };

export function isExtraPricingMode(value: unknown): value is ExtraPricingMode {
  return typeof value === "string" && (EXTRA_PRICING_MODES as readonly string[]).includes(value);
}

/** Map a DB row to the view model the website and the pricing use. */
export function toWebsiteExtra(
  row: WebsiteExtraRow,
  locale: WebsiteLocale,
  options: { defaultLocale?: WebsiteLocale } = {},
): WebsiteExtra {
  return {
    id: row.id,
    code: row.code,
    name: pickLocalized(row.name as LocalizedText, locale, { ...options, fallback: row.code }),
    description: pickLocalized(row.description as LocalizedText, locale, options),
    pricingMode: isExtraPricingMode(row.pricing_mode) ? row.pricing_mode : "per_stay",
    priceCents: Math.max(0, Math.round(Number(row.price_cents ?? 0))),
    currency: row.currency ?? null,
    maxQuantity: Math.max(1, Math.round(Number(row.max_quantity ?? 1))),
    imageUrl: row.image_url ?? null,
  };
}

/** How many times the unit price is charged for one unit of quantity. */
export function extraPriceMultiplier(mode: ExtraPricingMode, ctx: ExtraContext): number {
  const nights = Math.max(1, ctx.nights);
  const persons = Math.max(1, ctx.adults + ctx.children);
  const rooms = Math.max(1, ctx.rooms);
  switch (mode) {
    case "per_night":
      return nights;
    case "per_person":
      return persons;
    case "per_person_night":
      return persons * nights;
    case "per_room":
      return rooms;
    case "per_room_night":
      return rooms * nights;
    case "per_stay":
    default:
      return 1;
  }
}

export function extraLineTotal(extra: WebsiteExtra, quantity: number, ctx: ExtraContext): number {
  const clamped = Math.min(Math.max(1, Math.round(quantity)), extra.maxQuantity);
  return extra.priceCents * clamped * extraPriceMultiplier(extra.pricingMode, ctx);
}

/**
 * Price a guest's selection. Unknown ids and non-positive quantities are dropped
 * (never an error the guest cannot act on), quantities are clamped to the
 * hotel's maximum, and the order follows the hotel's configured order.
 */
export function priceExtras(
  selection: ExtraSelection[],
  extras: WebsiteExtra[],
  ctx: ExtraContext,
): { lines: ExtraLine[]; totalCents: number } {
  const wanted = new Map<string, number>();
  for (const entry of selection) {
    const quantity = Math.round(Number(entry?.quantity ?? 0));
    if (!entry?.extraId || !Number.isFinite(quantity) || quantity < 1) continue;
    wanted.set(entry.extraId, quantity);
  }
  const lines: ExtraLine[] = [];
  for (const extra of extras) {
    const quantity = wanted.get(extra.id);
    if (!quantity) continue;
    const clamped = Math.min(quantity, extra.maxQuantity);
    lines.push({
      extraId: extra.id,
      code: extra.code,
      label: extra.name,
      pricingMode: extra.pricingMode,
      quantity: clamped,
      unitPriceCents: extra.priceCents,
      totalCents: extraLineTotal(extra, clamped, ctx),
    });
  }
  return { lines, totalCents: lines.reduce((sum, line) => sum + line.totalCents, 0) };
}
