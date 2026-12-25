// Default master data seeded on hotel creation so a new property is operational
// immediately (Elektra/Protel-style). All values are editable afterwards in
// Settings — this is the single source, not a parallel system. Codes are stable
// identifiers (uppercase); names are user-facing, stored in the hotel's language
// (lib/defaults/localize.ts) and may be renamed.

export type TaxKind = "accommodation" | "food" | "other" | "city_tax";

export type DefaultTax = { key: string; name: string; rate_percent: number; kind: TaxKind };

// `kind` is the fallback for invoice lines without their own rate; the highest
// active rate of a kind wins (resolveTaxRatePercent), so "other" means 20 %.
export const DEFAULT_TAXES: DefaultTax[] = [
  { key: "vat10", name: "USt 10%", rate_percent: 10, kind: "accommodation" },
  // Meals served in the house are taxed at 10 % (§ 10 Abs. 2 UStG); the 4.9 %
  // rate for groceries since 1 July 2026 excludes restaurant services.
  { key: "vat10food", name: "USt 10% Speisen", rate_percent: 10, kind: "food" },
  { key: "vat20", name: "USt 20%", rate_percent: 20, kind: "other" },
  { key: "vat13", name: "USt 13%", rate_percent: 13, kind: "other" },
  { key: "vat0", name: "USt 0%", rate_percent: 0, kind: "other" },
  { key: "city", name: "Ortstaxe / City Tax", rate_percent: 0, kind: "city_tax" },
];

export type DepartmentType = "revenue" | "payment" | "operational";
export type DefaultDepartment = { code: string; name: string; type: DepartmentType };

export const DEFAULT_DEPARTMENTS: DefaultDepartment[] = [
  { code: "FRONT_OFFICE", name: "Front Office", type: "operational" },
  { code: "ACCOMMODATION", name: "Accommodation", type: "revenue" },
  { code: "BREAKFAST", name: "Breakfast", type: "revenue" },
  { code: "RESTAURANT", name: "Restaurant", type: "revenue" },
  { code: "BAR", name: "Bar", type: "revenue" },
  { code: "SPA", name: "Spa", type: "revenue" },
  { code: "MINIBAR", name: "Mini Bar", type: "revenue" },
  { code: "LAUNDRY", name: "Laundry", type: "revenue" },
  { code: "PARKING", name: "Parking", type: "revenue" },
  { code: "LATE_CHECKOUT", name: "Late Checkout", type: "revenue" },
  { code: "CONFERENCE", name: "Conference", type: "revenue" },
  { code: "TRANSFER", name: "Transfer", type: "revenue" },
  { code: "HOUSEKEEPING", name: "Housekeeping", type: "operational" },
  { code: "POS", name: "POS", type: "revenue" },
  { code: "OTHER", name: "Other", type: "revenue" },
];

export type RevenueCodeKind = "accommodation" | "food" | "beverage" | "extra" | "city_tax" | "payment" | "refund";
export type DefaultRevenueCode = {
  code: string;
  name: string;
  departmentCode: string;
  taxKey: string;
  kind: RevenueCodeKind;
};

export const DEFAULT_REVENUE_CODES: DefaultRevenueCode[] = [
  { code: "ROOM", name: "Room", departmentCode: "ACCOMMODATION", taxKey: "vat10", kind: "accommodation" },
  { code: "BREAKFAST", name: "Breakfast", departmentCode: "BREAKFAST", taxKey: "vat10food", kind: "food" },
  { code: "RESTAURANT", name: "Restaurant", departmentCode: "RESTAURANT", taxKey: "vat10food", kind: "food" },
  { code: "BAR", name: "Bar", departmentCode: "BAR", taxKey: "vat20", kind: "beverage" },
  { code: "SPA", name: "Spa", departmentCode: "SPA", taxKey: "vat20", kind: "extra" },
  { code: "MINIBAR", name: "Mini Bar", departmentCode: "MINIBAR", taxKey: "vat20", kind: "beverage" },
  { code: "PARKING", name: "Parking", departmentCode: "PARKING", taxKey: "vat20", kind: "extra" },
  { code: "TRANSFER", name: "Transfer", departmentCode: "TRANSFER", taxKey: "vat20", kind: "extra" },
  { code: "LAUNDRY", name: "Laundry", departmentCode: "LAUNDRY", taxKey: "vat20", kind: "extra" },
  { code: "LATE_CHECKOUT", name: "Late Checkout", departmentCode: "LATE_CHECKOUT", taxKey: "vat10", kind: "accommodation" },
  { code: "CITY_TAX", name: "City Tax", departmentCode: "FRONT_OFFICE", taxKey: "city", kind: "city_tax" },
  { code: "OTHER", name: "Other", departmentCode: "OTHER", taxKey: "vat20", kind: "extra" },
];

export type ProductKind = "accommodation" | "food" | "extra" | "city_tax";
export type DefaultProduct = {
  code: string;
  name: string;
  departmentCode: string;
  revenueCode: string;
  taxKey: string;
  kind: ProductKind;
  price_gross_cents: number;
  /** free-text catalog group (products.category); drives the Bar POS tabs */
  category?: string;
};

// Bar POS menu categories (free text on products.category, mapped onto the
// terminal tabs by lib/pos/bar-types.mapCategory).
const CAT = {
  cocktails: "Cocktails",
  wine: "Wine",
  beer: "Beer",
  coffee: "Coffee",
  dessert: "Dessert",
  snack: "Snacks",
  premium: "Premium",
  soft: "Soft Drinks",
} as const;

// The pre-loaded bar menu: the bar's best sellers, live in the catalog from
// day one so the Bar POS terminal is operational without manual data entry.
const BAR_MENU_PRODUCTS: DefaultProduct[] = [
  // Cocktails
  { code: "BAR_ESPRESSO_MARTINI", name: "Espresso Martini", category: CAT.cocktails, departmentCode: "BAR", revenueCode: "BAR", taxKey: "vat20", kind: "food", price_gross_cents: 1050 },
  { code: "BAR_NEGRONI", name: "Negroni", category: CAT.cocktails, departmentCode: "BAR", revenueCode: "BAR", taxKey: "vat20", kind: "food", price_gross_cents: 980 },
  { code: "BAR_MOJITO", name: "Mojito", category: CAT.cocktails, departmentCode: "BAR", revenueCode: "BAR", taxKey: "vat20", kind: "food", price_gross_cents: 900 },
  { code: "BAR_APEROL_SPRITZ", name: "Aperol Spritz", category: CAT.cocktails, departmentCode: "BAR", revenueCode: "BAR", taxKey: "vat20", kind: "food", price_gross_cents: 950 },
  { code: "BAR_MARGARITA", name: "Margarita", category: CAT.cocktails, departmentCode: "BAR", revenueCode: "BAR", taxKey: "vat20", kind: "food", price_gross_cents: 850 },
  { code: "BAR_WHISKEY_SOUR", name: "Whiskey Sour", category: CAT.cocktails, departmentCode: "BAR", revenueCode: "BAR", taxKey: "vat20", kind: "food", price_gross_cents: 930 },
  // Wine
  { code: "BAR_WINE_RED", name: "Red Wine by the Glass", category: CAT.wine, departmentCode: "BAR", revenueCode: "BAR", taxKey: "vat20", kind: "food", price_gross_cents: 730 },
  { code: "BAR_WINE_WHITE", name: "White Wine by the Glass", category: CAT.wine, departmentCode: "BAR", revenueCode: "BAR", taxKey: "vat20", kind: "food", price_gross_cents: 730 },
  { code: "BAR_WINE_ROSE", name: "Rosé Wine by the Glass", category: CAT.wine, departmentCode: "BAR", revenueCode: "BAR", taxKey: "vat20", kind: "food", price_gross_cents: 750 },
  { code: "BAR_PROSECCO", name: "Prosecco by the Glass", category: CAT.wine, departmentCode: "BAR", revenueCode: "BAR", taxKey: "vat20", kind: "food", price_gross_cents: 800 },
  // Beer
  { code: "BAR_BEER_PREMIUM", name: "Premium Beer", category: CAT.beer, departmentCode: "BAR", revenueCode: "BAR", taxKey: "vat20", kind: "food", price_gross_cents: 650 },
  { code: "BAR_BEER_LOCAL", name: "Local Beer", category: CAT.beer, departmentCode: "BAR", revenueCode: "BAR", taxKey: "vat20", kind: "food", price_gross_cents: 450 },
  { code: "BAR_BEER_IPA", name: "Craft IPA", category: CAT.beer, departmentCode: "BAR", revenueCode: "BAR", taxKey: "vat20", kind: "food", price_gross_cents: 700 },
  // Coffee
  { code: "BAR_ESPRESSO", name: "Espresso", category: CAT.coffee, departmentCode: "BAR", revenueCode: "BAR", taxKey: "vat20", kind: "food", price_gross_cents: 300 },
  { code: "BAR_CAPPUCCINO", name: "Cappuccino", category: CAT.coffee, departmentCode: "BAR", revenueCode: "BAR", taxKey: "vat20", kind: "food", price_gross_cents: 400 },
  { code: "BAR_LATTE", name: "Caffè Latte", category: CAT.coffee, departmentCode: "BAR", revenueCode: "BAR", taxKey: "vat20", kind: "food", price_gross_cents: 430 },
  { code: "BAR_TURKISH_COFFEE", name: "Turkish Coffee", category: CAT.coffee, departmentCode: "BAR", revenueCode: "BAR", taxKey: "vat20", kind: "food", price_gross_cents: 330 },
  // Dessert
  { code: "BAR_CHEESECAKE", name: "Raspberry Cheesecake", category: CAT.dessert, departmentCode: "RESTAURANT", revenueCode: "RESTAURANT", taxKey: "vat10food", kind: "food", price_gross_cents: 800 },
  { code: "BAR_SOUFFLE", name: "Chocolate Soufflé", category: CAT.dessert, departmentCode: "RESTAURANT", revenueCode: "RESTAURANT", taxKey: "vat10food", kind: "food", price_gross_cents: 850 },
  { code: "BAR_TIRAMISU", name: "Tiramisu", category: CAT.dessert, departmentCode: "RESTAURANT", revenueCode: "RESTAURANT", taxKey: "vat10food", kind: "food", price_gross_cents: 780 },
  // Snacks
  { code: "BAR_CLUB_SANDWICH", name: "Club Sandwich", category: CAT.snack, departmentCode: "RESTAURANT", revenueCode: "RESTAURANT", taxKey: "vat10food", kind: "food", price_gross_cents: 880 },
  { code: "BAR_MIXED_NUTS", name: "Mixed Nuts", category: CAT.snack, departmentCode: "BAR", revenueCode: "BAR", taxKey: "vat20", kind: "food", price_gross_cents: 530 },
  { code: "BAR_CHEESE_PLATE", name: "Cheese Plate", category: CAT.snack, departmentCode: "RESTAURANT", revenueCode: "RESTAURANT", taxKey: "vat10food", kind: "food", price_gross_cents: 1050 },
  { code: "BAR_OLIVE_PLATE", name: "Olive Plate", category: CAT.snack, departmentCode: "RESTAURANT", revenueCode: "RESTAURANT", taxKey: "vat10food", kind: "food", price_gross_cents: 400 },
  // Premium
  { code: "BAR_SINGLE_MALT", name: "Single Malt Whisky", category: CAT.premium, departmentCode: "BAR", revenueCode: "BAR", taxKey: "vat20", kind: "food", price_gross_cents: 1380 },
  { code: "BAR_GIN_TONIC", name: "Premium Gin & Tonic", category: CAT.premium, departmentCode: "BAR", revenueCode: "BAR", taxKey: "vat20", kind: "food", price_gross_cents: 1200 },
  { code: "BAR_CHAMPAGNE", name: "Champagne by the Glass", category: CAT.premium, departmentCode: "BAR", revenueCode: "BAR", taxKey: "vat20", kind: "food", price_gross_cents: 1550 },
  { code: "BAR_COGNAC", name: "Cognac", category: CAT.premium, departmentCode: "BAR", revenueCode: "BAR", taxKey: "vat20", kind: "food", price_gross_cents: 1450 },
  // Soft Drink
  { code: "BAR_MINERAL_WATER", name: "Mineral Water (750 ml)", category: CAT.soft, departmentCode: "BAR", revenueCode: "BAR", taxKey: "vat20", kind: "food", price_gross_cents: 230 },
  { code: "BAR_COLA", name: "Cola", category: CAT.soft, departmentCode: "BAR", revenueCode: "BAR", taxKey: "vat20", kind: "food", price_gross_cents: 280 },
  { code: "BAR_FRESH_ORANGE", name: "Fresh Orange Juice", category: CAT.soft, departmentCode: "BAR", revenueCode: "BAR", taxKey: "vat20", kind: "food", price_gross_cents: 380 },
  { code: "BAR_LEMONADE", name: "Homemade Lemonade", category: CAT.soft, departmentCode: "BAR", revenueCode: "BAR", taxKey: "vat20", kind: "food", price_gross_cents: 350 },
];

export const DEFAULT_PRODUCTS: DefaultProduct[] = [
  // Bar / drinks (generic articles for folio posting)
  { code: "WATER", name: "Water", category: CAT.soft, departmentCode: "BAR", revenueCode: "BAR", taxKey: "vat20", kind: "food", price_gross_cents: 350 },
  { code: "COFFEE", name: "Coffee", category: CAT.coffee, departmentCode: "BAR", revenueCode: "BAR", taxKey: "vat20", kind: "food", price_gross_cents: 380 },
  { code: "TEA", name: "Tea", category: CAT.coffee, departmentCode: "BAR", revenueCode: "BAR", taxKey: "vat20", kind: "food", price_gross_cents: 380 },
  { code: "SOFT_DRINK", name: "Soft Drink", category: CAT.soft, departmentCode: "BAR", revenueCode: "BAR", taxKey: "vat20", kind: "food", price_gross_cents: 420 },
  { code: "BEER", name: "Beer", category: CAT.beer, departmentCode: "BAR", revenueCode: "BAR", taxKey: "vat20", kind: "food", price_gross_cents: 500 },
  { code: "WINE", name: "Wine", category: CAT.wine, departmentCode: "BAR", revenueCode: "BAR", taxKey: "vat20", kind: "food", price_gross_cents: 650 },
  { code: "COCKTAIL", name: "Cocktail", category: CAT.cocktails, departmentCode: "BAR", revenueCode: "BAR", taxKey: "vat20", kind: "food", price_gross_cents: 950 },
  // The pre-loaded bar menu (best sellers)
  ...BAR_MENU_PRODUCTS,
  // Restaurant / meals
  { code: "BREAKFAST", name: "Breakfast", departmentCode: "BREAKFAST", revenueCode: "BREAKFAST", taxKey: "vat10food", kind: "food", price_gross_cents: 1500 },
  { code: "LUNCH", name: "Lunch", departmentCode: "RESTAURANT", revenueCode: "RESTAURANT", taxKey: "vat10food", kind: "food", price_gross_cents: 2500 },
  { code: "DINNER", name: "Dinner", departmentCode: "RESTAURANT", revenueCode: "RESTAURANT", taxKey: "vat10food", kind: "food", price_gross_cents: 3500 },
  { code: "ROOM_SERVICE", name: "Room Service", departmentCode: "RESTAURANT", revenueCode: "RESTAURANT", taxKey: "vat10food", kind: "food", price_gross_cents: 1800 },
  // Spa
  { code: "MASSAGE", name: "Massage", departmentCode: "SPA", revenueCode: "SPA", taxKey: "vat20", kind: "extra", price_gross_cents: 6000 },
  { code: "SAUNA", name: "Sauna", departmentCode: "SPA", revenueCode: "SPA", taxKey: "vat20", kind: "extra", price_gross_cents: 2500 },
  // Parking
  { code: "PARKING_DAY", name: "Parking Day", departmentCode: "PARKING", revenueCode: "PARKING", taxKey: "vat20", kind: "extra", price_gross_cents: 1500 },
  { code: "PARKING_NIGHT", name: "Parking Night", departmentCode: "PARKING", revenueCode: "PARKING", taxKey: "vat20", kind: "extra", price_gross_cents: 1000 },
  // Late checkout
  { code: "LATE_CHECKOUT", name: "Late Checkout", departmentCode: "LATE_CHECKOUT", revenueCode: "LATE_CHECKOUT", taxKey: "vat10", kind: "accommodation", price_gross_cents: 3000 },
  // Laundry
  { code: "LAUNDRY_SHIRT", name: "Shirt", departmentCode: "LAUNDRY", revenueCode: "LAUNDRY", taxKey: "vat20", kind: "extra", price_gross_cents: 500 },
  { code: "LAUNDRY_DRESS", name: "Dress", departmentCode: "LAUNDRY", revenueCode: "LAUNDRY", taxKey: "vat20", kind: "extra", price_gross_cents: 900 },
  { code: "LAUNDRY_SUIT", name: "Suit", departmentCode: "LAUNDRY", revenueCode: "LAUNDRY", taxKey: "vat20", kind: "extra", price_gross_cents: 1200 },
  // Other
  { code: "EXTRA_BED", name: "Extra Bed", departmentCode: "OTHER", revenueCode: "OTHER", taxKey: "vat10", kind: "accommodation", price_gross_cents: 2500 },
  { code: "BABY_BED", name: "Baby Bed", departmentCode: "OTHER", revenueCode: "OTHER", taxKey: "vat10", kind: "accommodation", price_gross_cents: 0 },
  { code: "TRANSFER", name: "Transfer", departmentCode: "TRANSFER", revenueCode: "TRANSFER", taxKey: "vat20", kind: "extra", price_gross_cents: 3000 },
  { code: "AIRPORT_TRANSFER", name: "Airport Transfer", departmentCode: "TRANSFER", revenueCode: "TRANSFER", taxKey: "vat20", kind: "extra", price_gross_cents: 5000 },
];

export type DefaultOutlet = { code: string; name: string; departmentCode: string; revenueCode: string };

export const DEFAULT_POS_OUTLETS: DefaultOutlet[] = [
  { code: "REST", name: "Restaurant", departmentCode: "RESTAURANT", revenueCode: "RESTAURANT" },
  { code: "BAR", name: "Bar", departmentCode: "BAR", revenueCode: "BAR" },
];

export type DefaultBoardType = { code: string; name: string };

export const DEFAULT_BOARD_TYPES: DefaultBoardType[] = [
  { code: "RO", name: "Room Only" },
  { code: "BB", name: "Bed & Breakfast" },
  { code: "HB", name: "Half Board" },
  { code: "FB", name: "Full Board" },
  { code: "AI", name: "All Inclusive" },
];

export type DefaultRateType = { code: string; name: string; is_default: boolean };

export const DEFAULT_RATE_TYPES: DefaultRateType[] = [
  { code: "STD", name: "Standard Rate", is_default: true },
  { code: "NREF", name: "Non-Refundable", is_default: false },
  { code: "CORP", name: "Corporate Rate", is_default: false },
];

export type DefaultCurrency = { code: string; symbol: string; decimals: number; exchange_rate: number; auto_update: boolean };

// is_default is assigned at seed time to the hotel's primary currency; every
// other currency starts disabled-rate 1 until the first exchange-rate sync.
export const DEFAULT_CURRENCIES: DefaultCurrency[] = [
  { code: "EUR", symbol: "€", decimals: 2, exchange_rate: 1, auto_update: true },
  { code: "USD", symbol: "$", decimals: 2, exchange_rate: 1, auto_update: true },
  { code: "GBP", symbol: "£", decimals: 2, exchange_rate: 1, auto_update: true },
  { code: "TRY", symbol: "₺", decimals: 2, exchange_rate: 1, auto_update: true },
  { code: "CHF", symbol: "CHF", decimals: 2, exchange_rate: 1, auto_update: true },
];

export type PaymentMethodKind = "cash" | "card" | "bank_transfer" | "online";
export type DefaultPaymentMethod = { code: string; name: string; kind: PaymentMethodKind };

// `kind` maps onto the existing payments.method enum so recorded payments stay
// on a single source; the catalog is what the UI offers.
export const DEFAULT_PAYMENT_METHODS: DefaultPaymentMethod[] = [
  { code: "CASH", name: "Cash", kind: "cash" },
  { code: "VISA", name: "Visa", kind: "card" },
  { code: "MASTERCARD", name: "Mastercard", kind: "card" },
  { code: "AMEX", name: "Amex", kind: "card" },
  { code: "DEBIT", name: "Debit Card", kind: "card" },
  { code: "BANK_TRANSFER", name: "Bank Transfer", kind: "bank_transfer" },
  { code: "ONLINE", name: "Online Payment", kind: "online" },
  { code: "INVOICE", name: "Invoice", kind: "bank_transfer" },
  { code: "VOUCHER", name: "Voucher", kind: "online" },
  { code: "COMPANY", name: "Company Account", kind: "bank_transfer" },
];

export type DefaultPosTable = { name: string; capacity: number };

// Bar floor plan: names carry the area (Salon / Terrace / VIP / Bar) so the
// Bar POS table map can group them without a schema change.
export const DEFAULT_POS_TABLES: DefaultPosTable[] = [
  ...Array.from({ length: 8 }, (_, i) => ({ name: `Salon ${i + 1}`, capacity: i % 3 === 2 ? 6 : 4 })),
  ...Array.from({ length: 4 }, (_, i) => ({ name: `Terrace ${i + 1}`, capacity: 4 })),
  ...Array.from({ length: 2 }, (_, i) => ({ name: `VIP ${i + 1}`, capacity: 8 })),
  ...Array.from({ length: 4 }, (_, i) => ({ name: `Bar ${i + 1}`, capacity: 2 })),
];

// Room type capacity defaults for the rate engine (`room_types`). Room
// categories (the sellable inventory with prices) stay user-defined; these give
// every hotel a standard capacity skeleton to link categories and rates to.
export type DefaultRoomType = {
  code: string;
  name: string;
  standard_occupancy: number;
  max_adults: number;
  max_children: number;
  max_total: number;
  max_infants: number;
  allows_extra_bed: boolean;
};

export const DEFAULT_ROOM_TYPES: DefaultRoomType[] = [
  { code: "SGL", name: "Single", standard_occupancy: 1, max_adults: 1, max_children: 0, max_total: 1, max_infants: 1, allows_extra_bed: false },
  { code: "DBL", name: "Double", standard_occupancy: 2, max_adults: 2, max_children: 1, max_total: 3, max_infants: 1, allows_extra_bed: true },
  { code: "TWN", name: "Twin", standard_occupancy: 2, max_adults: 2, max_children: 1, max_total: 3, max_infants: 1, allows_extra_bed: true },
  { code: "TRP", name: "Triple", standard_occupancy: 3, max_adults: 3, max_children: 1, max_total: 4, max_infants: 1, allows_extra_bed: false },
  { code: "SUI", name: "Suite", standard_occupancy: 2, max_adults: 3, max_children: 2, max_total: 5, max_infants: 1, allows_extra_bed: true },
  { code: "FAM", name: "Family Room", standard_occupancy: 4, max_adults: 2, max_children: 3, max_total: 5, max_infants: 1, allows_extra_bed: true },
];

// Guest/age defaults (`age_bands`): drive child pricing and occupancy counting.
// Internal guest_type values stay English enums; names are editable labels.
// Bands must cover 0–99 without gaps so every guest age resolves to a band.
export type DefaultAgeBand = {
  name: string;
  min_age: number;
  max_age: number;
  guest_type: "infant" | "child" | "teen" | "adult";
  counts_as_occupant: boolean;
  counts_as_adult: boolean;
  sort_order: number;
};

export const DEFAULT_AGE_BANDS: DefaultAgeBand[] = [
  { name: "Infant", min_age: 0, max_age: 2, guest_type: "infant", counts_as_occupant: false, counts_as_adult: false, sort_order: 10 },
  { name: "Child", min_age: 3, max_age: 12, guest_type: "child", counts_as_occupant: true, counts_as_adult: false, sort_order: 20 },
  { name: "Teen", min_age: 13, max_age: 17, guest_type: "teen", counts_as_occupant: true, counts_as_adult: false, sort_order: 30 },
  { name: "Adult", min_age: 18, max_age: 99, guest_type: "adult", counts_as_occupant: true, counts_as_adult: true, sort_order: 40 },
];

// Rate plan defaults (`rate_plans`): the sellable price plans. `meal_plan` must
// reference an existing board type code so folio meal posting stays linked.
export type DefaultRatePlan = {
  code: string;
  name: string;
  meal_plan: string; // must be a DEFAULT_BOARD_TYPES code
  pricing_model: "PER_ROOM" | "PER_PERSON" | "OCCUPANCY_BASED" | "DERIVED" | "PACKAGE";
  is_refundable: boolean;
};

export const DEFAULT_RATE_PLANS: DefaultRatePlan[] = [
  { code: "RO", name: "Room Only", meal_plan: "RO", pricing_model: "PER_ROOM", is_refundable: true },
  { code: "BB", name: "Bed & Breakfast", meal_plan: "BB", pricing_model: "PER_ROOM", is_refundable: true },
  { code: "HB", name: "Half Board", meal_plan: "HB", pricing_model: "PER_ROOM", is_refundable: true },
  { code: "FB", name: "Full Board", meal_plan: "FB", pricing_model: "PER_ROOM", is_refundable: true },
  { code: "NREF", name: "Non-Refundable", meal_plan: "RO", pricing_model: "PER_ROOM", is_refundable: false },
];

// ── Reservation classification & rules defaults ─────────────────────────────
export type DefaultMarket = { code: string; name: string };
export const DEFAULT_MARKETS: DefaultMarket[] = [
  { code: "DOMESTIC", name: "Domestic" },
  { code: "EUROPE", name: "Europe" },
  { code: "INTERNATIONAL", name: "International" },
];

export type DefaultSegmentGroup = { name: string };
export const DEFAULT_SEGMENT_GROUPS: DefaultSegmentGroup[] = [
  { name: "Leisure" },
  { name: "Corporate" },
  { name: "Groups" },
];

export type DefaultSegment = { code: string; name: string; groupName: string };
export const DEFAULT_SEGMENTS: DefaultSegment[] = [
  { code: "FIT", name: "Leisure FIT", groupName: "Leisure" },
  { code: "PACKAGE", name: "Leisure Package", groupName: "Leisure" },
  { code: "CORP", name: "Corporate", groupName: "Corporate" },
  { code: "GOV", name: "Government", groupName: "Corporate" },
  { code: "TOUR", name: "Tour Group", groupName: "Groups" },
  { code: "MICE", name: "MICE", groupName: "Groups" },
];

export type SourceCategory = "direct" | "agency" | "ota" | "walk_in" | "corporate" | "other";
export type DefaultSourceCode = { code: string; name: string; category: SourceCategory };
export const DEFAULT_SOURCE_CODES: DefaultSourceCode[] = [
  { code: "DIRECT", name: "Direct", category: "direct" },
  { code: "PHONE", name: "Phone", category: "direct" },
  { code: "EMAIL", name: "Email", category: "direct" },
  { code: "WEBSITE", name: "Website", category: "direct" },
  { code: "WALKIN", name: "Walk-in", category: "walk_in" },
  { code: "OTA", name: "OTA", category: "ota" },
  { code: "AGENCY", name: "Travel Agency", category: "agency" },
  { code: "CORPORATE", name: "Corporate", category: "corporate" },
];

export type ReasonType = "cancellation" | "room_change" | "upgrade" | "downgrade" | "late_checkout" | "early_checkout" | "no_show" | "queue" | "discount" | "other";
export type DefaultReason = { code: string; name: string; reason_type: ReasonType };
export const DEFAULT_REASONS: DefaultReason[] = [
  { code: "CXL_GUEST", name: "Guest request", reason_type: "cancellation" },
  { code: "CXL_NOSHOW", name: "No-show", reason_type: "cancellation" },
  { code: "CXL_OVERBOOK", name: "Overbooking", reason_type: "cancellation" },
  { code: "RC_GUEST", name: "Guest request", reason_type: "room_change" },
  { code: "RC_MAINT", name: "Maintenance", reason_type: "room_change" },
  { code: "UPG_GUEST", name: "Guest request", reason_type: "upgrade" },
  { code: "UPG_COMP", name: "Complimentary", reason_type: "upgrade" },
  { code: "DWN_AVAIL", name: "Availability", reason_type: "downgrade" },
  { code: "LATE_CO", name: "Guest request", reason_type: "late_checkout" },
  { code: "EARLY_CO", name: "Guest request", reason_type: "early_checkout" },
  { code: "NOSHOW", name: "No-show", reason_type: "no_show" },
  { code: "QUEUE_NOTREADY", name: "Room not ready", reason_type: "queue" },
  { code: "DISC_LOYALTY", name: "Loyalty", reason_type: "discount" },
];

export type PenaltyType = "none" | "first_night" | "percentage" | "full" | "fixed";
export type DefaultCancellationRule = { code: string; name: string; days_before_arrival: number | null; penalty_type: PenaltyType; penalty_value: number | null; option_days: number | null };
export const DEFAULT_CANCELLATION_RULES: DefaultCancellationRule[] = [
  { code: "FLEX", name: "Flexible", days_before_arrival: 1, penalty_type: "none", penalty_value: null, option_days: 3 },
  { code: "STD7", name: "7 days before arrival", days_before_arrival: 7, penalty_type: "first_night", penalty_value: null, option_days: null },
  { code: "NONREF", name: "Non-refundable", days_before_arrival: null, penalty_type: "full", penalty_value: null, option_days: null },
];

// ---------------------------------------------------------------------------
// Country default packs. A pack bundles every definition set a new hotel needs
// plus the operational system defaults for that market. Austria (AT) is the
// first implemented pack — the tax set above is the Austrian USt structure
// (10% accommodation and food, 13% reduced, 20% standard, Ortstaxe). Additional
// countries (e.g. TR) get their own pack here later instead of forking the
// seeding logic.
// ---------------------------------------------------------------------------

export type CountryDefaults = {
  country: string; // ISO 3166-1 alpha-2
  timezone: string;
  currency: string;
  checkin_time: string; // HH:MM
  checkout_time: string; // HH:MM
  taxes: DefaultTax[];
  departments: DefaultDepartment[];
  revenueCodes: DefaultRevenueCode[];
  products: DefaultProduct[];
  posOutlets: DefaultOutlet[];
  posTables: DefaultPosTable[];
  boardTypes: DefaultBoardType[];
  rateTypes: DefaultRateType[];
  ratePlans: DefaultRatePlan[];
  roomTypes: DefaultRoomType[];
  ageBands: DefaultAgeBand[];
  currencies: DefaultCurrency[];
  paymentMethods: DefaultPaymentMethod[];
  markets: DefaultMarket[];
  segmentGroups: DefaultSegmentGroup[];
  segments: DefaultSegment[];
  sourceCodes: DefaultSourceCode[];
  reasons: DefaultReason[];
  cancellationRules: DefaultCancellationRule[];
};

export const AUSTRIA_DEFAULTS: CountryDefaults = {
  country: "AT",
  timezone: "Europe/Vienna",
  currency: "EUR",
  checkin_time: "15:00",
  checkout_time: "11:00",
  taxes: DEFAULT_TAXES,
  departments: DEFAULT_DEPARTMENTS,
  revenueCodes: DEFAULT_REVENUE_CODES,
  products: DEFAULT_PRODUCTS,
  posOutlets: DEFAULT_POS_OUTLETS,
  posTables: DEFAULT_POS_TABLES,
  boardTypes: DEFAULT_BOARD_TYPES,
  rateTypes: DEFAULT_RATE_TYPES,
  ratePlans: DEFAULT_RATE_PLANS,
  roomTypes: DEFAULT_ROOM_TYPES,
  ageBands: DEFAULT_AGE_BANDS,
  currencies: DEFAULT_CURRENCIES,
  paymentMethods: DEFAULT_PAYMENT_METHODS,
  markets: DEFAULT_MARKETS,
  segmentGroups: DEFAULT_SEGMENT_GROUPS,
  segments: DEFAULT_SEGMENTS,
  sourceCodes: DEFAULT_SOURCE_CODES,
  reasons: DEFAULT_REASONS,
  cancellationRules: DEFAULT_CANCELLATION_RULES,
};

// Austria is the only implemented pack; it also serves as the fallback until
// other country packs (Turkey next) are defined, so seeding never leaves a
// hotel without linked definitions.
export function getCountryDefaults(country?: string | null): CountryDefaults {
  const normalized = (country ?? "").trim().toUpperCase();
  if (normalized === "AT") return AUSTRIA_DEFAULTS;
  return AUSTRIA_DEFAULTS;
}
