// Shared types for the dedicated Bar POS terminal (/bar-pos).
// The server page maps PMS data (products, pos_tables, pos_checks,
// reservations, folio balances) into this shape; demo fallbacks fill the gaps
// where a hotel has not configured its own catalog/floor yet.

import type { AppLanguage } from "@/lib/i18n";
import type { PosThemeConfig } from "@/lib/pos/theme";

export type BarPosCategoryKey =
  | "cocktails"
  | "wine"
  | "beer"
  | "coffee"
  | "dessert"
  | "snack"
  | "premium"
  | "soft";

export const BAR_POS_CATEGORIES: BarPosCategoryKey[] = [
  "cocktails",
  "wine",
  "beer",
  "coffee",
  "dessert",
  "snack",
  "premium",
  "soft",
];

export type BarPosProduct = {
  id: string;
  /** true → catalog fallback item (not a DB product); ordered as a manual line */
  demo: boolean;
  code: string | null;
  name: string;
  category: BarPosCategoryKey;
  priceCents: number;
  taxRatePercent: number;
  /** emoji glyph used instead of photography (no third-party assets) */
  icon: string;
  description: string | null;
  prepMinutes: number | null;
  portion: string | null;
  ingredients: string | null;
  allergens: string | null;
  /** name of the recommended pairing item */
  pairing: string | null;
  popular: boolean;
};

export type BarPosModifierOption = {
  id: string;
  label: string;
  priceDeltaCents: number;
};

export type BarPosModifierGroup = {
  id: string;
  label: string;
  options: BarPosModifierOption[];
  defaultOptionId: string;
};

export type BarPosTableArea = "salon" | "terrace" | "vip" | "bar";
export type BarPosTableShape = "round" | "square" | "rectangle" | "banquet" | "oval" | "highTop" | "sofa" | "booth";

export type BarPosFloorElementKind = "wall" | "divider" | "zone" | "label";
/** walls: solid/soft/glass/dashed · dividers: solid(line)/dashed/rail/plant */
export type BarPosFloorElementStyle = "solid" | "dashed" | "soft" | "glass" | "rail" | "plant";
export type BarPosZoneTone = "gold" | "green" | "purple" | "rose" | "slate";

export type BarPosFloorElement = {
  id: string;
  kind: BarPosFloorElementKind;
  label: string;
  /** area tab the element belongs to; legacy payloads without area load as "salon" */
  area?: BarPosTableArea;
  x: number;
  y: number;
  w: number;
  h: number;
  rotation?: number;
  zIndex?: number;
  locked?: boolean;
  style?: BarPosFloorElementStyle;
  /** zone tint strength in percent (4–60) */
  opacity?: number;
  /** label text size in world px */
  fontSize?: number;
  /** zone tint color */
  tone?: BarPosZoneTone;
};

export type BarPosFloorLayout = {
  /** v1: tables+elements without element.area · v2: adds per-area elements, booth shape, tone/fontSize */
  version: 1 | 2;
  tables: BarPosTable[];
  elements: BarPosFloorElement[];
};

export type BarPosTable = {
  id: string;
  /** true → demo floor plan entry (hotel has no pos_tables rows yet) */
  demo: boolean;
  name: string;
  capacity: number;
  area: BarPosTableArea;
  shape?: BarPosTableShape;
  x?: number;
  y?: number;
  w?: number;
  h?: number;
  zone?: string | null;
  rotation?: number;
  zIndex?: number;
  locked?: boolean;
};

export type BarPosCheckItem = {
  id: string;
  description: string;
  quantity: number;
  unitPriceCents: number;
  taxRatePercent: number;
  lineGrossCents: number;
};

export type BarPosOpenCheck = {
  id: string;
  tableLabel: string | null;
  reservationId: string | null;
  roomNumber: string | null;
  guestName: string | null;
  openedAt: string;
  items: BarPosCheckItem[];
};

export type BarPosReservation = {
  id: string;
  status: string;
  roomNumber: string | null;
  roomCategory: string | null;
  guestName: string;
  vip: boolean;
  checkIn: string;
  checkOut: string;
  adults: number;
  children: number;
  balanceCents: number;
  folioLocked: boolean;
  email: string | null;
  phone: string | null;
};

export type BarPosSettledItem = {
  description: string;
  quantity: number;
  lineGrossCents: number;
};

export type BarPosSettledCheck = {
  id: string;
  settledAt: string;
  method: "room" | "cash" | "card";
  totalCents: number;
  itemCount: number;
  tableLabel: string | null;
};

export type BarPosDailyStats = {
  totalCents: number;
  settledCount: number;
  byMethodCents: Record<"room" | "cash" | "card", number>;
  /** 24 buckets (hotel-local hour) of settled gross cents */
  hourlyCents: number[];
  topSellers: BarPosSettledItem[];
  recent: BarPosSettledCheck[];
};

export type BarPosStaff = {
  name: string;
  role: string;
  canManagePosTheme: boolean;
  /** owner/manager — may post price-override and arbitrary manual lines. */
  canPostManual: boolean;
};

/** Active, folio-postable revenue code offered in the manual-line dialog. */
export type BarPosRevenueCode = {
  id: string;
  code: string | null;
  name: string;
};

export type BarPosBootstrap = {
  hotel: { id: string; name: string; currency: string; timezone: string };
  staff: BarPosStaff;
  language: AppLanguage;
  products: BarPosProduct[];
  productsAreDemo: boolean;
  tables: BarPosTable[];
  tableLayout: BarPosFloorLayout;
  tablesAreDemo: boolean;
  /** preferred outlet for new checks; null → server auto-provisions a bar outlet */
  outletId: string | null;
  /** Active + posts_to_folio revenue codes (owner/manager manual-line routing). */
  revenueCodes: BarPosRevenueCode[];
  openChecks: BarPosOpenCheck[];
  reservations: BarPosReservation[];
  daily: BarPosDailyStats;
  categoryCounts: Partial<Record<BarPosCategoryKey, number>>;
  posTheme: PosThemeConfig;
  /** When true, the add_pos_product_items RPC (capability v1) is applied and the
   *  terminal batches catalog lines atomically; otherwise it uses the legacy
   *  per-line path. */
  atomicProductItems: boolean;
  /** When true, the save_pos_basket RPC (capability v1) is applied and the
   *  terminal commits the WHOLE basket — catalog + authorized manual/custom-price
   *  lines + item notes + order-level check note — in ONE transaction. When false
   *  the terminal blocks baskets that need it (manual/custom/notes) and only a
   *  pure plain-catalog basket may post via the catalog-only path. */
  atomicBasket: boolean;
};

/**
 * Map a free-text product.category (PMS "Artikelgruppe") onto a POS tab.
 * Returns null when the text matches no bar category — the caller decides
 * whether the product belongs on the bar terminal at all.
 */
export function mapCategory(raw: string | null | undefined): BarPosCategoryKey | null {
  const value = (raw ?? "").toLocaleLowerCase("tr");
  if (!value) return null;
  if (/cocktail|kokteyl/.test(value)) return "cocktails";
  if (/wein|wine|şarap|sarap|sekt|prosecco|champag|şampanya/.test(value)) return "wine";
  if (/bier|beer|bira/.test(value)) return "beer";
  if (/kaffee|coffee|kahve|espresso|tee|tea|çay|cay/.test(value)) return "coffee";
  if (/dessert|tatlı|tatli|kuchen|cake|süß|sweet/.test(value)) return "dessert";
  if (/snack|atıştırma|atistirma|sandwich|food|essen|yemek/.test(value)) return "snack";
  if (/premium|whisk|viski|cognac|konyak|gin|cin|vodka|votka|rum|raki|rakı|spirit/.test(value)) return "premium";
  if (/soft|alkolsüz|alkolsuz|saft|juice|su$|wasser|water|cola|limonata|soda/.test(value)) return "soft";
  return null;
}

/** DrinkIcon glyph key used for a product when the catalog defines none. */
export function categoryIcon(category: BarPosCategoryKey): string {
  switch (category) {
    case "cocktails":
      return "martini";
    case "wine":
      return "wine";
    case "beer":
      return "beer";
    case "coffee":
      return "coffee";
    case "dessert":
      return "dessert";
    case "snack":
      return "sandwich";
    case "premium":
      return "rocks";
    case "soft":
      return "highball";
  }
}
