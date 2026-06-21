// Default master data seeded on hotel creation so a new property is operational
// immediately (Elektra/Protel-style). All values are editable afterwards in
// Settings — this is the single source, not a parallel system. Codes are stable
// identifiers (uppercase); names are user-facing and may be renamed.

export type TaxKind = "accommodation" | "food" | "other" | "city_tax";

export type DefaultTax = { key: string; name: string; rate_percent: number; kind: TaxKind };

// Order matters: the first active rate per `kind` is the fallback for that kind
// (resolveTaxRatePercent), so the standard 20% precedes the 0% "other" rate.
export const DEFAULT_TAXES: DefaultTax[] = [
  { key: "vat10", name: "USt 10%", rate_percent: 10, kind: "accommodation" },
  { key: "vat13", name: "USt 13%", rate_percent: 13, kind: "food" },
  { key: "vat20", name: "USt 20%", rate_percent: 20, kind: "other" },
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
  { code: "BREAKFAST", name: "Breakfast", departmentCode: "BREAKFAST", taxKey: "vat10", kind: "food" },
  { code: "RESTAURANT", name: "Restaurant", departmentCode: "RESTAURANT", taxKey: "vat13", kind: "food" },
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
};

export const DEFAULT_PRODUCTS: DefaultProduct[] = [
  // Bar / drinks
  { code: "WATER", name: "Water", departmentCode: "BAR", revenueCode: "BAR", taxKey: "vat20", kind: "food", price_gross_cents: 350 },
  { code: "COFFEE", name: "Coffee", departmentCode: "BAR", revenueCode: "BAR", taxKey: "vat20", kind: "food", price_gross_cents: 380 },
  { code: "TEA", name: "Tea", departmentCode: "BAR", revenueCode: "BAR", taxKey: "vat20", kind: "food", price_gross_cents: 380 },
  { code: "SOFT_DRINK", name: "Soft Drink", departmentCode: "BAR", revenueCode: "BAR", taxKey: "vat20", kind: "food", price_gross_cents: 420 },
  { code: "BEER", name: "Beer", departmentCode: "BAR", revenueCode: "BAR", taxKey: "vat20", kind: "food", price_gross_cents: 500 },
  { code: "WINE", name: "Wine", departmentCode: "BAR", revenueCode: "BAR", taxKey: "vat20", kind: "food", price_gross_cents: 650 },
  { code: "COCKTAIL", name: "Cocktail", departmentCode: "BAR", revenueCode: "BAR", taxKey: "vat20", kind: "food", price_gross_cents: 950 },
  // Restaurant / meals
  { code: "BREAKFAST", name: "Breakfast", departmentCode: "BREAKFAST", revenueCode: "BREAKFAST", taxKey: "vat10", kind: "food", price_gross_cents: 1500 },
  { code: "LUNCH", name: "Lunch", departmentCode: "RESTAURANT", revenueCode: "RESTAURANT", taxKey: "vat13", kind: "food", price_gross_cents: 2500 },
  { code: "DINNER", name: "Dinner", departmentCode: "RESTAURANT", revenueCode: "RESTAURANT", taxKey: "vat13", kind: "food", price_gross_cents: 3500 },
  { code: "ROOM_SERVICE", name: "Room Service", departmentCode: "RESTAURANT", revenueCode: "RESTAURANT", taxKey: "vat13", kind: "food", price_gross_cents: 1800 },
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

export const DEFAULT_POS_TABLES: DefaultPosTable[] = Array.from({ length: 10 }, (_, i) => ({
  name: `Table ${i + 1}`,
  capacity: 4,
}));
