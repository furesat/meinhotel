import { z } from "zod";
import { sharedFieldHelpers } from "@/lib/validations/hotel-definition";

// ---------------------------------------------------------------------------
// Setup 03 — "Varsayılan Otel Ayarları 2".
//
// ~200 mostly-boolean settings across ~20 sub-sections. Instead of hand-writing
// every schema and form, the whole screen is described as a data catalog. The
// catalog drives BOTH the Zod schema (buildGroupSchema) and the UI renderer,
// and every group plugs into the same saveHotelDefinitionGroupAction. Adding a
// setting is a one-line catalog entry plus a DE/EN/TR label.
// ---------------------------------------------------------------------------

export type FieldType =
  | "toggle"
  | "text"
  | "textarea"
  | "number"
  | "email"
  | "time"
  | "date"
  | "currency"
  | "select"
  | "department"
  | "revenue"
  | "roomType"
  | "agency"
  | "boardType"
  | "rateType"
  | "paymentMethod"
  | "market"
  | "segment"
  | "source";

export type FieldDef = { key: string; type: FieldType; options?: readonly string[] };
export type GroupDef = { key: string; fields: FieldDef[] };

// Reference field types resolve to option lists loaded from real definitions.
export const REFERENCE_TYPES: FieldType[] = ["department", "revenue", "roomType", "agency", "boardType", "rateType", "paymentMethod", "market", "segment", "source"];

// compact constructors ------------------------------------------------------
const t = (key: string): FieldDef => ({ key, type: "toggle" });
const n = (key: string): FieldDef => ({ key, type: "number" });
const x = (key: string): FieldDef => ({ key, type: "text" });
const cur = (key: string): FieldDef => ({ key, type: "currency" });
const dep = (key: string): FieldDef => ({ key, type: "department" });
const rev = (key: string): FieldDef => ({ key, type: "revenue" });
const room = (key: string): FieldDef => ({ key, type: "roomType" });
const agcy = (key: string): FieldDef => ({ key, type: "agency" });
const board = (key: string): FieldDef => ({ key, type: "boardType" });
const rate = (key: string): FieldDef => ({ key, type: "rateType" });
const pay = (key: string): FieldDef => ({ key, type: "paymentMethod" });
const mkt = (key: string): FieldDef => ({ key, type: "market" });
const seg = (key: string): FieldDef => ({ key, type: "segment" });
const src = (key: string): FieldDef => ({ key, type: "source" });
const sel = (key: string, options: readonly string[]): FieldDef => ({ key, type: "select", options });

export const SETUP03_CATALOG: GroupDef[] = [
  // 1) Required fields when opening a reservation
  {
    key: "reservationRequired",
    fields: [t("resReqMarket"), t("resReqNames"), t("resReqSource"), t("resReqSegment"), t("resReqPrePaymentBeforeCheckin"), t("resCheckChildAges")],
  },
  // 2) Default values pre-filled on a new reservation
  {
    key: "reservationDefaults",
    fields: [
      x("resDefNationality"),
      room("resDefRoomTypeId"),
      rate("resDefRateTypeId"),
      board("resDefBoardTypeId"),
      sel("resDefPayerType", ["guest", "agency", "company"]),
      pay("resDefPaymentMethodId"),
      x("resDefContract"),
      cur("resDefCurrency"),
      mkt("resDefMarket"),
      seg("resDefSegment"),
      src("resDefSource"),
      agcy("resDefVirtualFolioAgencyId"),
      agcy("resDefAgencyId"),
      n("resDefAdults"),
      n("resDefPosLimit"),
      n("resRepeaterPosLimit"),
      t("resManualPriceActive"),
      t("resDiscountActive"),
      t("resUserBasedManualDiscountActive"),
      t("resHidePoliceListButton"),
      t("resDisableManualPrice"),
      t("resManualPriceReasonRequired"),
    ],
  },
  // 3) Other reservation behaviour rules
  {
    key: "reservationOther",
    fields: [
      sel("resDiscountInfoType", ["nameAndPercent", "percentOnly", "nameOnly", "none"]),
      t("resOptionAutoSet"),
      t("resCancelAfterOptionIfUnpaid"),
      t("resUseCancelRulesTable"),
      t("resDefaultCancelReasonRequired"),
      sel("resRoomStatusAfterCancel", ["dirty", "clean", "inspected", "keep"]),
      n("resMaxShortLimit"),
      n("resMinRepeatForUnpaidCheckin"),
      t("resBlockDateNotEditable"),
      t("resOnlyFrontOfficeChangeRoomNo"),
      t("resInhouseRoomChangeReasonRequired"),
      t("resRoomChangeReasonRequired"),
      t("resUpgradeReasonRequired"),
      t("resLateCheckoutReasonRequired"),
      t("resEarlyCheckoutReasonRequired"),
      t("resQueueReasonRequired"),
      t("resBlockRoomPlanDateChange"),
      t("resCatchDuplicate"),
      t("resCheckRoomTypeCapacity"),
      t("resSendRoomBedTypeToReservation"),
      t("resSendBedTypeToBlock"),
      t("resUseRoomChangePlansInAvailability"),
      t("resVirtualFolioZeroPax"),
      t("resPostAccommodationToAgencyWindow"),
      t("resAutoPosCardOnGuestCard"),
      n("resFolioCashUpperLimit"),
      t("resExtraPosDiscountGroupActive"),
      t("resConfirmSystemActive"),
      t("resApproveReservationOnCheckin"),
      t("resGuestNameCheckBeforeUpdate"),
      t("resAgencyPaymentPolicyCheck"),
      t("resRoundDiscountRate"),
      t("resKeepPendingStatusAfterPayment"),
      t("resMaskGuestNamesMobile"),
      t("resHideNotePopup"),
      t("resShowCompanyInfo"),
      t("resHideRoomPlanBalance"),
      t("resUseSubHotels"),
      x("resCopyExcludeColumns"),
      n("resConfirmReminderDays"),
      x("resTgaSendType"),
    ],
  },
  // 4) Report settings
  { key: "reports", fields: [t("repReportTypeFrxPdf"), t("repContractNewPage")] },
  // 5) Empty-room list settings
  {
    key: "emptyRoomList",
    fields: [t("erlExcludeClosed"), t("erlIncludeBlocked"), t("erlExcludeInhouse"), t("erlIncludePlannedRoomChange"), t("erlSendBedTypeToBlock")],
  },
  // 6) Misc operational rules ("Diğer Ayarlar")
  {
    key: "reservationMisc",
    fields: [
      t("miscOnlyBanquetModule"),
      t("miscSetExchangeDateOnFirstPayment"),
      t("miscResCardExchangeRateActive"),
      t("miscSyncCheckoutWithTransferTime"),
      t("miscTourOperatorStopSaleCheck"),
      t("miscRecalcChannelPrices"),
      t("miscBlockEntryRoomTypeRequired"),
      t("miscCreateVirtualFolioForNeighborHotel"),
      t("miscWriteExchangeDiffToFolioOnCheckin"),
      t("miscShowCreditPaymentsInFrontCash"),
      t("miscCheckInMissingPaymentReasonRequired"),
      t("miscCheckRoomSafeOnCheckout"),
      t("miscUniqueCardNoInInhouse"),
      t("miscOpenRegFormAfterCheckin"),
      t("miscMultiCashActive"),
      t("miscUseRoomRackForFrontOffice"),
      t("miscShowSelectedRowNotesInList"),
      t("miscShowFrontFolioOnResCard"),
      t("miscKeepBabyOutOfChildScope"),
      n("miscUserTimeoutMinutes"),
    ],
  },
  // 7) Default department & revenue routing #2 (extra revenue types)
  {
    key: "departments2",
    fields: [
      dep("d2CompDept"), rev("d2CompRev"),
      dep("d2BanquetDept"), rev("d2BanquetRev"),
      dep("d2BanquetEquipDept"), rev("d2BanquetEquipRev"),
      dep("d2BanquetMenuDept"), rev("d2BanquetMenuRev"),
      dep("d2RoomUpsellDept"), rev("d2RoomUpsellRev"),
      dep("d2EarlyCheckinDept"), rev("d2EarlyCheckinRev"),
      dep("d2LateCheckoutDept"), rev("d2LateCheckoutRev"),
      dep("d2BonusDept"), rev("d2BonusRev"),
      dep("d2ExchangeDiffDept"), rev("d2ExchangeDiffRev"),
      dep("d2ParkDept"), rev("d2ParkRev"),
      dep("d2ParkEntranceDept"), rev("d2ParkEntranceRev"),
      dep("d2CreditCardDept"),
      dep("d2UnusedCardsDept"), rev("d2UnusedCardsRev"),
      n("d2DefaultEntranceFee"),
      dep("d2PrepaidTransferDept"),
      dep("d2BankCommissionDept"),
    ],
  },
  // 8) Guest card settings
  {
    key: "guest",
    fields: [
      t("gReqEmail"), t("gReqPhone"), t("gReqPhoneOrEmailOrId"), t("gReqTcknOrPassport"), t("gReqBirthDate"), t("gReqGender"), t("gReqNationality"), t("gReqTitle"),
      t("gUpdateFirstGuestNationality"),
      x("gGuestCheckReservationStatus"),
      sel("gNameType", ["firstLast", "lastFirst"]),
      t("gDupPhone"), t("gDupEmail"), t("gDupPassport"),
      t("gConsentKvkk"), t("gConsentEmail"), t("gConsentPhone"), t("gConsentSms"), t("gConsentWhatsapp"),
    ],
  },
  // 9) Forecast settings
  {
    key: "forecast",
    fields: [cur("fcCurrency"), t("fcUseSaleDateExchangeForFuture"), t("fcSnapshotAtDayEnd"), t("fcStartFromToday"), t("fcIncludeTS"), t("fcIncludeWaiting"), t("fcIncludeBlocks"), t("fcIncludeClosed"), t("fcBoardIncludedPrice")],
  },
  // 10) Day-end settings
  {
    key: "dayEnd",
    fields: [
      t("deAsync"),
      sel("deExpectedArrivalStatus", ["cancel", "keep", "noShow"]),
      t("deRoomPriceZeroStop"),
      t("dePrepaidFolioBalanceStop"),
      t("deCheckoutFoliosControl"),
      t("deCancelRoomChangePlans"),
      t("deDayEndPosOpenTableControl"),
      t("deRepriceDailyEntries"),
      t("deUpdateNotCheckedInReservations"),
      t("deExtendNotCheckedOutInhouse"),
      t("deOptionsNotEditable"),
    ],
  },
  // 11) Integration settings
  {
    key: "integrations",
    fields: [
      x("intIptvEndpoint"), x("intStaticIps"),
      dep("intPayTvDept"), rev("intPayTvRev"),
      x("intIptvCheckin"), x("intIptvCheckout"), x("intIptvMessage"),
      x("intSignatureType"),
      t("intAutoDoorCode"), t("intUseTrServer"), t("intAcOn"), t("intAutoRoomCardAfterCheckin"), t("intPrepareGuestCardOnlyForInhouseList"),
    ],
  },
  // 12) Online check-in / contactless guest app
  {
    key: "guestApp",
    fields: [
      t("gaSkipIdScanOnlineCheckin"), t("gaSkipLastName2"), t("gaSendSmsToHotelForOnlineRes"), t("gaEmailDepartmentOnReviewAction"),
      t("gaOnlineSurveysEditable"), t("gaHideOnlineCheckinPriceType"), t("gaRoomOverCapacityEntry"),
      t("gaUsePriceCodePricing"), t("gaUseGuestAppWithoutReservation"), t("gaAddTaxToDailyPrices"), t("gaPastDatedReviewAllowed"),
      t("gaAutoSaveSurveyComments"), t("gaShowOnlineCheckinPlate"),
      t("gaDiscountQuotaActive"), t("gaHotelTurkeyForForeignAgencies"), t("gaUpdateGuestReviewByFinalStatus"), t("gaSurveyCommentsNotEditable"), t("gaPriceCodeFixedExchangeActive"),
      n("gaSignatureAgeLimit"), n("gaReservationsPerHour"), n("gaSurveyScoreType"),
      x("gaHomePagePath"),
    ],
  },
  // 13) Contactless app facility reservation limits
  {
    key: "contactlessFacilities",
    fields: [n("cfReservationLimit"), n("cfEveryHowManyDays"), n("cfMaxPerPeriod"), n("cfDaysAfterCheckin"), n("cfMinMinutesTransferSale")],
  },
  // 14) Group / chain hotel settings
  { key: "groupHotel", fields: [t("ghHideInGroupList"), t("ghHideRevenuesInGroup")] },
  // 15) Housekeeping settings
  {
    key: "housekeeping",
    fields: [
      t("hkMaidUseLocation"), t("hkMaidConsiderPosition"), t("hkMaidConsiderFloor"), t("hkTurnDownService"),
      t("hkMarkAllDirtyAtDayEnd"), t("hkMinibarExpectedAfterCheckout"), t("hkHidePaxInHkReports"),
      x("hkCheckinAllowedRoomStatuses"),
      sel("hkDayEndOccupiedRoomStatus", ["dirty", "clean", "inspected"]),
      n("hkLegionellaControlDays"), n("hkSheetChangePeriod"), n("hkRoomCleaningPeriod"), n("hkMinibarControlPeriod"),
      n("hkBabyCribCount"), n("hkExtraBedCount"),
    ],
  },
  // 16) Invoice settings
  {
    key: "invoice",
    fields: [
      t("invRequireBeforeCheckout"), t("invRequireClBeforeCheckout"), t("invClOnlyOutsideBackOffice"),
      t("invAddReservationInfoBulk"), t("invDateMustBeCheckout"), t("invNoChangeAfterIntegration"),
      t("invDateNotEditable"), t("invCheckExchangeInBulk"), t("invNoChangeAfterDayEnd"),
      t("invAutoNoteField"), t("invSelectedCurrency"), t("invOnlyOnePaymentType"),
      t("invGuestInvoiceShowCurrency"), t("invUseFolioExchangeForInvoice"), t("invNoInvoiceUnder18"),
      t("invRefundInvoiceActive"), t("invClNotClosedBeforeDeparture"), t("invNoNegativeLines"), t("invShowAgesInNote"),
      sel("invLineType", ["deptAndRevenue", "revenueOnly", "deptOnly"]),
      sel("invPrepaymentDateType", ["programDate", "invoiceDate", "checkinDate"]),
      x("invLanguage"), x("invKdv1Label"),
    ],
  },
  // 17) Invoice line display columns
  {
    key: "invoiceLines",
    fields: [
      t("ilShowRezId"), t("ilShowRoomType"), t("ilShowTotalPrice"), t("ilShowRoomNo"), t("ilShowFirstGuest"),
      t("ilShowNote"), t("ilShowPaxFormula"), t("ilShowVoucher"), t("ilShowBoardType"), t("ilShowColumnHeader"), t("ilShowAgency"),
    ],
  },
  // 18) City ledger / receivables
  {
    key: "cityLedger",
    fields: [t("clCheckAgencyClStatus"), t("clInvoiceOnlyBackOffice"), t("clCreateVoucherAtDayEndForUninvoiced"), t("clWarnOnClPaymentWhenExtended"), n("clHideAmountInOfficialGuestList")],
  },
  // 19) Stock settings
  { key: "stock", fields: [t("stkNoNegativeBalance"), t("stkFifoPricing"), t("stkProductionMode")] },
  // 20) Accounting collection codes
  { key: "accountCodes", fields: [x("acCashCode"), x("acCreditCardCode"), x("acDepositCode"), x("acAdvanceCode")] },
  // 21) Front-office exchange settings
  {
    key: "frontOfficeExchange",
    fields: [
      x("foeFolioPaymentExchangeDate"),
      x("foeFolioSpendExchangeMode"),
      sel("foePrepaymentTransferType", ["checkin", "checkout", "reservation"]),
      n("foeExchangeBreakPercent"),
      x("foeExchangeBreakRateType"),
      t("foePrepaymentToAgencyWindow"),
      t("foeLockPaymentExchangeRate"),
      t("foeLockFolioLine"),
      t("foeClWithReservationCurrency"),
      t("foeUseExchangeBreakForExtraPayments"),
      t("foeUseExchangeBreakForExtraSpends"),
      t("foeExchangeBreakMenuPassive"),
    ],
  },
];

export const SETUP03_GROUPS = SETUP03_CATALOG.map((g) => g.key);

// Map a field type to its Zod schema. Reference types and the currency store a
// value that points at a real definition; the rest are plain scalars.
function fieldSchema(field: FieldDef): z.ZodTypeAny {
  const h = sharedFieldHelpers;
  switch (field.type) {
    case "toggle":
      return h.checkbox;
    case "number":
      return h.optInt(0);
    case "email":
      return h.optionalEmail;
    case "time":
      return h.optionalTime;
    case "date":
      return h.optionalDate;
    case "currency":
      return h.optionalCurrency;
    case "textarea":
      return h.longText;
    case "department":
    case "revenue":
    case "roomType":
    case "agency":
    case "boardType":
    case "rateType":
    case "paymentMethod":
    case "market":
    case "segment":
    case "source":
      return h.optionalUuid;
    case "select":
      return z
        .enum((field.options && field.options.length ? field.options : ["_"]) as [string, ...string[]])
        .optional()
        .or(z.literal(""))
        .transform((v) => v || null);
    case "text":
    default:
      return h.trimmed;
  }
}

export function buildGroupSchema(fields: FieldDef[]) {
  const shape: Record<string, z.ZodTypeAny> = {};
  for (const field of fields) shape[field.key] = fieldSchema(field);
  return z.object(shape);
}

// group key → schema, ready to merge into the shared schema map.
export const setup03Schemas: Record<string, z.ZodObject<z.ZodRawShape>> = Object.fromEntries(
  SETUP03_CATALOG.map((g) => [g.key, buildGroupSchema(g.fields)]),
);
