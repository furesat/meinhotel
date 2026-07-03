import { z } from "zod";

// Validation for the hotel-definition settings groups. Every group is parsed
// independently so each accordion form saves on its own. Output objects are
// plain and JSON-serializable — they are merged into hotels.settings.hotelDefinition.

const trimmed = z.string().trim().optional().or(z.literal("")).transform((v) => v || null);
const longText = z.string().trim().max(5000).optional().or(z.literal("")).transform((v) => v || null);
const checkbox = z
  .union([z.literal("on"), z.literal("true"), z.literal("1"), z.boolean()])
  .optional()
  .transform((v) => v === "on" || v === "true" || v === "1" || v === true);
const optionalUuid = z.string().uuid().optional().or(z.literal("")).transform((v) => v || null);
const optionalEmail = z.string().trim().email().optional().or(z.literal("")).transform((v) => v || null);
const optionalCurrency = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{3}$/, "Use a 3-letter currency code, e.g. EUR")
  .optional()
  .or(z.literal(""))
  .transform((v) => v || null);
const optionalTime = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:MM time.")
  .optional()
  .or(z.literal(""))
  .transform((v) => v || null);
const optionalDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD date.")
  .optional()
  .or(z.literal(""))
  .transform((v) => v || null);
const optionalColor = z
  .string()
  .trim()
  .optional()
  .or(z.literal(""))
  .transform((v) => v || null)
  .refine((v) => v === null || /^#([0-9a-fA-F]{6})$/.test(v), "Use a hex color like #9352f4");
const optionalJson = z
  .string()
  .trim()
  .optional()
  .or(z.literal(""))
  .transform((v) => v || null)
  .refine((v) => {
    if (v === null) return true;
    try {
      JSON.parse(v);
      return true;
    } catch {
      return false;
    }
  }, "Invalid JSON.");

const optInt = (min = 0, max?: number) => {
  const n = max === undefined ? z.coerce.number().int().min(min) : z.coerce.number().int().min(min).max(max);
  return z.union([z.literal(""), n]).optional().transform((v) => (v === "" || v === undefined ? null : (v as number)));
};
const optFloat = (min: number, max: number) =>
  z.union([z.literal(""), z.coerce.number().min(min).max(max)]).optional().transform((v) => (v === "" || v === undefined ? null : (v as number)));

// Shared so the data-driven Setup-03 field catalog can build group schemas
// from the same primitives without re-implementing them.
export const sharedFieldHelpers = { trimmed, longText, checkbox, optionalUuid, optionalEmail, optionalCurrency, optionalTime, optionalDate, optInt, optFloat };

export const OWNERSHIP_TYPES = ["hotel", "apart", "hostel", "resort", "boutique", "villa", "pension", "other"] as const;
export const KBS_MODES = ["police", "gendarmerie", "none"] as const;
export const BOARD_SPLIT_METHODS = ["active", "passive"] as const;
export const DOOR_CARD_TYPES = ["none", "vingcard", "onity", "salto", "other"] as const;
export const PORTAL_VISIBILITY = ["public", "hidden"] as const;

// 1) Basic hotel profile (Grundeinstellungen extras beyond the real columns).
export const hotelProfileSchema = z.object({
  logoUrl: trimmed,
  subdomain: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9-]*$/, "Only letters, numbers and hyphens.")
    .max(63)
    .optional()
    .or(z.literal(""))
    .transform((v) => v || null),
  hotelGroup: trimmed,
  authorizedPerson: trimmed,
  starRating: optInt(0, 7),
  conceptName: trimmed,
  ownershipType: z.enum(OWNERSHIP_TYPES),
  description: longText,
  roomCapacity: optInt(0),
  bedCapacity: optInt(0),
  officialRoomCapacity: optInt(0),
  officialBedCapacity: optInt(0),
  folioCurrency: optionalCurrency,
  posCurrency: optionalCurrency,
  latitude: optFloat(-90, 90),
  longitude: optFloat(-180, 180),
});

// 2) Default department & revenue routing.
export const departmentDefaultsSchema = z.object({
  accommodationDepartmentId: optionalUuid,
  accommodationRevenueCodeId: optionalUuid,
  switchboardDepartmentId: optionalUuid,
  switchboardRevenueCodeId: optionalUuid,
  transferDepartmentId: optionalUuid,
  transferRevenueCodeId: optionalUuid,
  noShowDepartmentId: optionalUuid,
  noShowRevenueCodeId: optionalUuid,
  cashDepartmentId: optionalUuid,
  cashFolioLabel: trimmed,
  prepaidInvoiceAccountName: trimmed,
});

// 3) General operational defaults.
export const generalDefaultsSchema = z.object({
  defaultLanguage: z.enum(["de", "tr", "en"]),
  reservationEmail: optionalEmail,
  timezone: trimmed,
  checkInTime: optionalTime,
  checkOutTime: optionalTime,
  paxFormula: trimmed,
  ratePaxFormula: trimmed,
  posVersion: trimmed,
  posDayEndHour: optInt(0, 23),
  boardSplitMethod: z.enum(BOARD_SPLIT_METHODS),
  doorCardType: z.enum(DOOR_CARD_TYPES),
  brand: trimmed,
});

// 4) Online reservation engine defaults.
export const onlineReservationDefaultsSchema = z.object({
  defaultRoomTypeId: optionalUuid,
  maxAdults: optInt(0),
  maxBabyAge: optInt(0),
  minChildAge: optInt(0),
  maxTeenAge: optInt(0),
  maxChildren: optInt(0),
  askBirthDate: checkbox,
  couplesOnly: checkbox,
  showPriceType: checkbox,
  whatsapp: trimmed,
  hideOnPortal: checkbox,
  onlineAgencyId: optionalUuid,
  useRoomMultiplier: checkbox,
  minStay: optInt(0),
  optionDays: optInt(0),
  seasonStart: optionalDate,
  seasonEnd: optionalDate,
  bookableAfterDays: optInt(0),
  maxVisibleRooms: optInt(0),
  visibleCommissionTypes: trimmed,
  sendStopAfterNegative: checkbox,
  cnameWeb: trimmed,
  chatId: trimmed,
  dashboardAppImageUrl: trimmed,
});

// 5) Identity reporting (KBS – police / gendarmerie).
export const notificationDefaultsSchema = z.object({
  kbsMode: z.enum(KBS_MODES),
  policeCode: trimmed,
  kbsUsername: trimmed,
  kbsPassword: trimmed,
  gendarmeriePersonnelId: trimmed,
  autoIdentityNotification: checkbox,
});

// 6) Accounting default accounts (chart-of-accounts codes, free text).
export const accountingDefaultsSchema = z.object({
  dailyFrontCashAdvanceCents: optInt(0),
  frontCashAccountingNo: trimmed,
  mainCashAccountCode: trimmed,
  accountingCode: trimmed,
  frontOfficeAccountCode: trimmed,
  accountingEmail: optionalEmail,
  roundingAccountName: trimmed,
  incomeAccountCode: trimmed,
  expenseAccountCode: trimmed,
  creditCardAccountCode: trimmed,
  bankAccountCode: trimmed,
});

// 7) Promotion limit alerts.
export const promotionAlertDefaultsSchema = z.object({
  percentageAlert: optInt(0, 100),
  smsRecipients: trimmed,
  emailRecipients: trimmed,
});

// 8) Theme / branding.
export const themeDefaultsSchema = z.object({
  logoUrl: trimmed,
  faviconUrl: trimmed,
  promotionPopup: longText,
  primaryColor: optionalColor,
  accentColor: optionalColor,
  warnColor: optionalColor,
  themeJson: optionalJson,
});

// 9) SMS settings.
export const smsDefaultsSchema = z.object({
  provider: trimmed,
  username: trimmed,
  password: trimmed,
  senderName: trimmed,
  reservationTemplate: longText,
  checkinTemplate: longText,
  paymentTemplate: longText,
  cancellationTemplate: longText,
  enabledEvents: trimmed,
});

// 10) External portal connection.
export const portalDefaultsSchema = z.object({
  enabled: checkbox,
  portalId: trimmed,
  visibility: z.enum(PORTAL_VISIBILITY),
  description: longText,
  contact: trimmed,
});

// Maps a settings.hotelDefinition group key to its schema. The server actions
// iterate this so a new group only needs a schema + a form.
export const hotelDefinitionSchemas = {
  profile: hotelProfileSchema,
  departments: departmentDefaultsSchema,
  general: generalDefaultsSchema,
  online: onlineReservationDefaultsSchema,
  notification: notificationDefaultsSchema,
  accounting: accountingDefaultsSchema,
  promotionAlerts: promotionAlertDefaultsSchema,
  theme: themeDefaultsSchema,
  sms: smsDefaultsSchema,
  portal: portalDefaultsSchema,
} as const;

export type HotelDefinitionGroup = keyof typeof hotelDefinitionSchemas;
export const HOTEL_DEFINITION_GROUPS = Object.keys(hotelDefinitionSchemas) as HotelDefinitionGroup[];
