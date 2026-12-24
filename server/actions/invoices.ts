/* eslint-disable @typescript-eslint/no-explicit-any */
"use server";

import { createHash } from "node:crypto";
import { hasCompleteRows } from "@/lib/finance/complete-read";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getCurrentHotel, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getInvoiceStrings } from "@/lib/invoices-i18n";
import { formatHotelDate, formatHotelDateRange } from "@/lib/dates/format";
import { nightsBetween } from "@/lib/dates";
import { folioExtraItems, takenFolioEntryIds, type BillableFolioEntry, type FolioExtraItem } from "@/lib/invoices/folio-extras";
import {
  computeInvoiceTotals,
  lineGrossCents,
  netFromGross,
  resolveTaxRatePercent,
} from "@/lib/invoices/money";
import {
  createInvoiceFromReservationSchema,
  createStandaloneInvoiceSchema,
  invoiceIdSchema,
  invoiceItemDeleteSchema,
  invoiceItemFromProductSchema,
  invoiceItemSchema,
  updateInvoiceItemSchema,
  updateRecipientSchema,
} from "@/lib/validations/invoices";
import {
  actionError,
  describeDbError,
  formString,
  safeRedirectPath,
} from "@/server/actions/helpers";
import {
  issueInvoiceTransaction,
  createCreditNoteTransaction,
  invoiceOutcomeMessage,
} from "@/lib/invoices/transactions";
import {
  resolveStayAccommodation,
  type StayAccommodation,
} from "@/lib/rate-engine/resolveStayAccommodation";
import { deriveReservationChildAges } from "@/lib/reservation-pricing/child-ages";
import {
  CommercialPricingError,
  isCommercialPricingError,
  commercialPricingMessage,
} from "@/lib/commercial-pricing/errors";
import { getAppLanguage } from "@/lib/i18n";
import { applyPropertyCityTax, computeCityTax, readCityTaxPolicy, type PropertyCityTax } from "@/lib/city-tax/city-tax";
import { requireHotelPermission } from "@/lib/auth/require-permission";
import { appErrorMessage, isAppError, toSafeErrorMessage } from "@/lib/app-errors";
import type { HotelPermission } from "@/lib/auth/permissions";
import type { AppLanguage } from "@/lib/i18n";
import type { InvoiceItemKind } from "@/types/domain";

const listPath = "/invoices";
const detailPath = (id: string) => `/invoices/${id}`;

async function currentHotel(errorPath = listPath) {
  const user = await requireUser();
  const hotel = await getCurrentHotel(user.id);
  if (!hotel) actionError(errorPath, "Create a hotel first.");
  return hotel;
}

/** Role gate for invoice actions; converts a denial to a safe redirect. */
async function authorizeInvoice(
  hotelId: string,
  permission: HotelPermission,
  errorPath = listPath,
) {
  try {
    return await requireHotelPermission(hotelId, permission);
  } catch (error) {
    if (isAppError(error)) actionError(errorPath, appErrorMessage(error.code));
    throw error;
  }
}

function revalidateInvoices(id?: string) {
  revalidatePath(listPath);
  if (id) revalidatePath(detailPath(id));
  revalidatePath("/reservations");
  revalidatePath("/reception");
}

type TaxRateRow = { kind: string; rate_percent: number; is_active: boolean };

async function loadTaxRates(hotelId: string): Promise<TaxRateRow[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("tax_rates")
    .select("kind, rate_percent, is_active")
    .eq("hotel_id", hotelId);
  return (data ?? []) as TaxRateRow[];
}

/** The registry's token rule (see `pms_valid_idem_token`): 8–200 chars from a
 *  restricted alphabet. Returns the trimmed key or null when unusable. */
function validIdempotencyKey(raw: string): string | null {
  const key = raw.trim();
  if (key.length < 8 || key.length > 200) return null;
  return /^[A-Za-z0-9:_.\-]+$/.test(key) ? key : null;
}

/** Derive a STABLE operation key from the request's own identity, so a retry of
 *  the same logical request (double-submit, network retry, re-run of the same
 *  bulk selection) reuses the key and replays instead of duplicating. A caller
 *  that legitimately wants a second invoice supplies its own distinct key. */
function stableOperationKey(prefix: string, parts: string[]): string {
  const digest = createHash("sha256").update(parts.join("|")).digest("hex");
  return `${prefix}:${digest}`;
}

function rateFor(kind: InvoiceItemKind, rates: TaxRateRow[]): number {
  // Snapshot of the configured rate; falls back to 0 when nothing is configured
  // (the UI surfaces a "configure in Settings" note and rates stay editable).
  return resolveTaxRatePercent(kind, rates) ?? 0;
}

/**
 * Best-effort accommodation pricing from the configurable rate engine. Returns
 * null (so the caller keeps the static category base price) whenever the rate
 * engine is not set up, not linked, or its schema is not migrated yet.
 */
async function loadStayAccommodation(
  supabase: Awaited<ReturnType<typeof createClient>>,
  hotelId: string,
  reservation: {
    id?: string | null;
    check_in: string;
    check_out: string;
    adults?: number | null;
    children?: number | null;
    rate_plan_id?: string | null;
    board_type_id?: string | null;
    rate_type_id?: string | null;
    agency_id?: string | null;
    rooms?: {
      room_categories?: { room_type_id?: string | null } | null;
    } | null;
  },
): Promise<StayAccommodation | null> {
  const roomTypeId = reservation.rooms?.room_categories?.room_type_id ?? null;
  if (!roomTypeId) return null;
  const db = supabase as any;

  // Authoritative child inputs from occupant data (never `children: []`). When a
  // child's age cannot be determined we THROW a typed child_ages_required so the
  // caller BLOCKS rate-based invoice generation instead of silently falling back
  // to a static amount that ignores the children (review item 13). A confirmed
  // pricing snapshot — the already-agreed frozen amount — is consulted before
  // this path, so blocking here only affects the unconfirmed rate-engine case.
  let children: { age: number }[] = [];
  const childCount = Number(reservation.children ?? 0);
  if (childCount > 0) {
    if (!reservation.id) throw new CommercialPricingError("child_ages_required", { missingChildAges: childCount });
    const { data: occupants, error: occupantsError } = await db
      .from("stay_guests")
      .select("role, age_at_checkin, guests(date_of_birth)")
      .eq("hotel_id", hotelId)
      .eq("reservation_id", reservation.id)
      .neq("occupant_status", "REMOVED");
    if (occupantsError) throw new CommercialPricingError("data_source_error", { source: "stay_guests" });
    const derived = deriveReservationChildAges({
      childCount,
      checkIn: reservation.check_in,
      occupants: (occupants ?? []).map((o: any) => ({
        role: o.role,
        ageAtCheckin: o.age_at_checkin,
        dateOfBirth: o.guests?.date_of_birth ?? null,
      })),
      fallbackChildAge: null,
    });
    if (derived.countMismatch) throw new CommercialPricingError("child_count_mismatch");
    if (derived.unknownCount > 0) throw new CommercialPricingError("child_ages_required", { missingChildAges: derived.unknownCount });
    children = derived.children;
  }
  // Rate plan resolution order: the plan explicitly linked on the reservation →
  // the best plan for the reservation's agency + board + rate type definitions
  // (so the receptionist only ever picks agency/board/rate on the form and the
  // matching prices flow automatically) → the hotel's first sellable plan.
  let ratePlan: any = null;
  if (reservation.rate_plan_id) {
    ({ data: ratePlan } = await db
      .from("rate_plans")
      .select("*")
      .eq("hotel_id", hotelId)
      .eq("id", reservation.rate_plan_id)
      .maybeSingle());
  }
  if (!ratePlan) {
    const { data: candidates } = await db
      .from("rate_plans")
      .select("*")
      .eq("hotel_id", hotelId)
      .eq("active", true)
      .order("created_at");
    const list = (candidates ?? []) as any[];
    const score = (plan: any) => {
      // Agency-private price lists never leak: a plan tied to an agency only
      // matches that agency's reservations (a direct guest never gets agency
      // prices). Board/rate mismatches also disqualify; unset plan links are
      // wildcards. Agency match outweighs board, board outweighs rate type.
      if (plan.agency_id && plan.agency_id !== reservation.agency_id) return -1;
      if (
        reservation.board_type_id &&
        plan.board_type_id &&
        plan.board_type_id !== reservation.board_type_id
      )
        return -1;
      if (
        reservation.rate_type_id &&
        plan.rate_type_id &&
        plan.rate_type_id !== reservation.rate_type_id
      )
        return -1;
      let value = 0;
      if (reservation.agency_id && plan.agency_id === reservation.agency_id)
        value += 4;
      if (
        reservation.board_type_id &&
        plan.board_type_id === reservation.board_type_id
      )
        value += 2;
      if (
        reservation.rate_type_id &&
        plan.rate_type_id === reservation.rate_type_id
      )
        value += 1;
      return value;
    };
    ratePlan =
      list
        .map((plan) => ({ plan, value: score(plan) }))
        .filter((x) => x.value >= 0)
        .sort((a, b) => b.value - a.value)[0]?.plan ?? null;
  }
  if (!ratePlan) return null;
  const ratePlanId = ratePlan.id as string;
  const [
    { data: roomType },
    { data: rateCalendar },
    { data: ageBands },
    { data: childRules },
    { data: promotionRules },
    { data: taxRules },
  ] = await Promise.all([
    db
      .from("room_types")
      .select("*")
      .eq("hotel_id", hotelId)
      .eq("id", roomTypeId)
      .maybeSingle(),
    db
      .from("rate_calendar")
      .select("*")
      .eq("hotel_id", hotelId)
      .eq("room_type_id", roomTypeId)
      .eq("rate_plan_id", ratePlanId)
      .gte("date", reservation.check_in)
      .lt("date", reservation.check_out)
      .order("priority", { ascending: false }),
    db
      .from("age_bands")
      .select("*")
      .eq("hotel_id", hotelId)
      .order("sort_order"),
    db
      .from("child_pricing_rules")
      .select("*")
      .eq("hotel_id", hotelId)
      .eq("rate_plan_id", ratePlanId)
      .eq("active", true),
    db
      .from("promotion_rules")
      .select("*")
      .eq("hotel_id", hotelId)
      .eq("active", true),
    db.from("tax_rules").select("*").eq("hotel_id", hotelId).eq("active", true),
  ]);
  return resolveStayAccommodation({
    roomType,
    ratePlan,
    rateCalendar: rateCalendar ?? [],
    ageBands: ageBands ?? [],
    childPricingRules: childRules ?? [],
    promotionRules: promotionRules ?? [],
    taxRules: taxRules ?? [],
    input: {
      checkIn: reservation.check_in,
      checkOut: reservation.check_out,
      adults: reservation.adults ?? 1,
      children,
    },
  });
}

async function loadConfirmedReservationPricing(
  supabase: Awaited<ReturnType<typeof createClient>>,
  hotelId: string,
  reservationId: string,
): Promise<{
  currency: string;
  nights: {
    stay_date: string;
    final_cents: number;
    discount_cents: number;
    tax_cents: number;
    source: string;
  }[];
} | null> {
  const { data, error } = await (
    supabase.from("reservation_pricing" as never) as any
  )
    .select(
      "currency, agreement_status, pricing_status, reservation_night_prices(stay_date, final_cents, discount_cents, tax_cents, source)",
    )
    .eq("hotel_id", hotelId)
    .eq("reservation_id", reservationId)
    .eq("agreement_status", "confirmed")
    .maybeSingle();
  if (error || !data) return null;
  const nights = [...((data.reservation_night_prices ?? []) as any[])]
    .map((night) => ({
      stay_date: String(night.stay_date),
      final_cents: Number(night.final_cents ?? 0),
      discount_cents: Number(night.discount_cents ?? 0),
      tax_cents: Number(night.tax_cents ?? 0),
      source: String(night.source ?? "rate_engine"),
    }))
    .sort((a, b) => a.stay_date.localeCompare(b.stay_date));
  return nights.length ? { currency: data.currency, nights } : null;
}

/** Recompute and persist the draft amount snapshots after any line change. */
async function recomputeDraftTotals(invoiceId: string, hotelId: string) {
  const supabase = await createClient();
  const { data: items } = await supabase
    .from("invoice_items")
    .select("quantity, unit_price_gross_cents, tax_rate_percent")
    .eq("invoice_id", invoiceId)
    .eq("hotel_id", hotelId);
  const totals = computeInvoiceTotals(
    (items ?? []) as {
      quantity: number;
      unit_price_gross_cents: number;
      tax_rate_percent: number;
    }[],
  );
  await supabase
    .from("invoices")
    .update({
      subtotal_net_cents: totals.subtotal_net_cents,
      tax_total_cents: totals.tax_total_cents,
      total_gross_cents: totals.total_gross_cents,
    })
    .eq("id", invoiceId)
    .eq("hotel_id", hotelId);
}

async function ensureDraft(
  invoiceId: string,
  hotelId: string,
  errorPath: string,
) {
  const supabase = await createClient();
  const { data } = await supabase
    .from("invoices")
    .select("status")
    .eq("id", invoiceId)
    .eq("hotel_id", hotelId)
    .maybeSingle();
  if (!data) actionError(errorPath, "Invoice not found.");
  if (data.status !== "draft")
    actionError(errorPath, "Only draft invoices can be edited.");
}

function recipientFromGuest(guest: Record<string, unknown> | null | undefined) {
  if (!guest)
    return {
      name: "",
      address: null as string | null,
      taxId: null as string | null,
    };
  const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  const company = str(guest.company_name);
  const personName = [str(guest.first_name), str(guest.last_name)]
    .filter(Boolean)
    .join(" ")
    .trim();
  const name = company || personName;
  let address = str(guest.billing_address);
  if (!address) {
    const cityLine = [str(guest.zip), str(guest.city)]
      .filter(Boolean)
      .join(" ")
      .trim();
    address = [str(guest.address_line), cityLine, str(guest.country)]
      .filter(Boolean)
      .join("\n");
  }
  return { name, address: address || null, taxId: str(guest.tax_id) || null };
}

/**
 * Invoice lines for the reservation's folio extras that are not yet on a
 * draft or issued invoice. Empty when the invoice-folio link column does not
 * exist yet (migration pending) — never double-bills.
 */
async function loadFolioExtraItems(
  supabase: Awaited<ReturnType<typeof createClient>>,
  hotelId: string,
  reservationId: string,
  firstSortOrder: number,
): Promise<{ extras: FolioExtraItem[]; alreadyInvoiced: boolean; incomplete?: boolean }> {
  const none = { extras: [] as FolioExtraItem[], alreadyInvoiced: false, incomplete: true };
  const [entriesResult, invoicesResult] = await Promise.all([
    (supabase.from("folio_entries" as never) as any)
      .select("id, entry_type, description, quantity, unit_price_gross_cents, amount_cents, tax_rate_percent, payment_id, source, posting_date", { count: "exact" })
      .eq("hotel_id", hotelId)
      .eq("reservation_id", reservationId)
      .limit(1000),
    (supabase.from("invoices") as any)
      .select("id, type, status", { count: "exact" })
      .eq("hotel_id", hotelId)
      .eq("reservation_id", reservationId),
  ]);
  if (!hasCompleteRows(entriesResult) || !hasCompleteRows(invoicesResult)) return none;
  const invoices = (invoicesResult.data ?? []) as { id: string; type: string; status: string }[];
  // A live (draft or issued) invoice already bills the room and Ortstaxe.
  const alreadyInvoiced = invoices.some((i) => i.type === "invoice" && (i.status === "draft" || i.status === "issued"));
  const entries = (entriesResult.data ?? []) as BillableFolioEntry[];
  if (!entries.length) return { extras: [], alreadyInvoiced };
  let links: { invoice_id: string; folio_entry_id: string | null }[] = [];
  if (invoices.length) {
    const linkResult = await (supabase.from("invoice_items" as never) as any)
      .select("invoice_id, folio_entry_id", { count: "exact" })
      .eq("hotel_id", hotelId)
      .in("invoice_id", invoices.map((invoice) => invoice.id))
      .not("folio_entry_id", "is", null);
    if (!hasCompleteRows(linkResult)) return none;
    links = linkResult.data ?? [];
  } else {
    // Probe the column once so a pending migration never produces lines the
    // RPC would reject.
    const { error } = await (supabase.from("invoice_items" as never) as any).select("folio_entry_id").limit(1);
    if (error) return none;
  }
  return { extras: folioExtraItems(entries, takenFolioEntryIds(invoices, links), firstSortOrder), alreadyInvoiced };
}

export async function createInvoiceFromReservation(formData: FormData) {
  const returnTo = safeRedirectPath(formString(formData,"return_to"),"/reservations");
  const hotel = await currentHotel(returnTo);
  await authorizeInvoice(hotel.id, "invoice.create_draft", returnTo);
  const parsed = createInvoiceFromReservationSchema.safeParse({
    reservation_id: formString(formData, "reservation_id"),
    manual_unit_price: formString(formData, "manual_unit_price"),
  });
  if (!parsed.success) actionError(returnTo, "Invalid reservation.");
  const manualUnitCents = parsed.data.manual_unit_price_cents;
  const supabase = await createClient();
  const guestSelect =
    "guests(first_name, last_name, company_name, tax_id, billing_address, address_line, city, zip, country)";
  const baseSelect = `id, hotel_id, room_id, check_in, check_out, adults, children, rooms(number, room_categories(name, base_price_cents)), ${guestSelect}`;
  const linkedSelect = `id, hotel_id, room_id, check_in, check_out, adults, children, rate_plan_id, board_type_id, rate_type_id, agency_id, rooms(number, room_categories(name, base_price_cents, room_type_id)), ${guestSelect}`;
  let { data: reservation, error } = await (
    supabase.from("reservations") as any
  )
    .select(linkedSelect)
    .eq("id", parsed.data.reservation_id)
    .eq("hotel_id", hotel.id)
    .maybeSingle();
  if (error) {
    // rate engine link columns not migrated yet: fall back to the static price model.
    ({ data: reservation, error } = await supabase
      .from("reservations")
      .select(baseSelect)
      .eq("id", parsed.data.reservation_id)
      .eq("hotel_id", hotel.id)
      .maybeSingle());
  }
  if (error) actionError(returnTo, error.message);
  if (!reservation) actionError(returnTo, "Reservation not found.");

  const r = reservation as Record<string, unknown>;
  const room = (r.rooms ?? null) as {
    number?: string;
    room_categories?: {
      name?: string;
      base_price_cents?: number | null;
    } | null;
  } | null;
  const category = room?.room_categories ?? null;
  const recipient = recipientFromGuest(
    (r.guests ?? null) as Record<string, unknown> | null,
  );
  const nights = nightsBetween(reservation.check_in, reservation.check_out);
  const rates = await loadTaxRates(hotel.id);
  const lang = (hotel.default_language ?? "de") as AppLanguage;
  const labels = getInvoiceStrings(lang);

  const accommodationRate = rateFor("accommodation", rates);
  const useManual = manualUnitCents != null && manualUnitCents > 0;
  // Resolve the accommodation pricing source BEFORE creating the invoice row, so
  // a block (e.g. unknown child ages) never leaves an empty draft behind.
  // Priority: manual override → confirmed reservation snapshot (already-agreed
  // frozen amount) → rate engine → static category fallback.
  const confirmedPricing = useManual
    ? null
    : await loadConfirmedReservationPricing(supabase, hotel.id, reservation.id);
  let stayAccommodation: StayAccommodation | null = null;
  if (!useManual && !confirmedPricing) {
    try {
      stayAccommodation = await loadStayAccommodation(supabase, hotel.id, reservation as any);
    } catch (err) {
      // Unknown child ages / occupancy mismatch must stop rate-based generation
      // with a translated, actionable message — not underprice via static base.
      if (isCommercialPricingError(err)) {
        actionError(returnTo, commercialPricingMessage(err.code, await getAppLanguage(), err.detail));
      }
      throw err;
    }
  }

  // Items are built here and persisted together with the header in ONE
  // transaction via create_reservation_invoice_atomic (review item 7) — the RPC
  // assigns invoice_id/hotel_id, so they are not part of the built rows.
  const items: {
    description: string;
    kind: InvoiceItemKind;
    quantity: number;
    unit_price_gross_cents: number;
    tax_rate_percent: number;
    line_gross_cents: number;
    sort_order: number;
  }[] = [];

  if (useManual) {
    // Manual nightly gross entered by the receptionist.
    const unitGross = manualUnitCents!;
    items.push({
      description: [
        labels.kinds.accommodation,
        room?.number ? `${room.number}` : null,
        formatHotelDateRange(reservation.check_in, reservation.check_out, lang),
      ]
        .filter(Boolean)
        .join(" · "),
      kind: "accommodation",
      quantity: nights,
      unit_price_gross_cents: unitGross,
      tax_rate_percent: accommodationRate,
      line_gross_cents: lineGrossCents(nights, unitGross),
      sort_order: 0,
    });
  } else if (confirmedPricing) {
    confirmedPricing.nights.forEach((night, index) => {
      items.push({
        description: [
          labels.kinds.accommodation,
          room?.number ? `${room.number}` : null,
          formatHotelDate(night.stay_date, lang),
        ]
          .filter(Boolean)
          .join(" · "),
        kind: "accommodation",
        quantity: 1,
        unit_price_gross_cents: night.final_cents,
        tax_rate_percent: accommodationRate,
        line_gross_cents: lineGrossCents(1, night.final_cents),
        sort_order: index,
      });
    });
  } else if (stayAccommodation) {
    // Rate engine priced the stay: one line per night so varying daily rates stay visible.
    stayAccommodation.nights.forEach((night, index) => {
      items.push({
        description: [
          labels.kinds.accommodation,
          room?.number ? `${room.number}` : null,
          formatHotelDate(night.date, lang),
        ]
          .filter(Boolean)
          .join(" · "),
        kind: "accommodation",
        quantity: 1,
        unit_price_gross_cents: night.grossCents,
        tax_rate_percent: accommodationRate,
        line_gross_cents: lineGrossCents(1, night.grossCents),
        sort_order: index,
      });
    });
    if (stayAccommodation.discountCents > 0) {
      // Promotion discount as a negative accommodation line (net/tax reduce proportionally).
      items.push({
        description: labels.promotionDiscount,
        kind: "accommodation",
        quantity: 1,
        unit_price_gross_cents: -stayAccommodation.discountCents,
        tax_rate_percent: accommodationRate,
        line_gross_cents: lineGrossCents(1, -stayAccommodation.discountCents),
        sort_order: items.length,
      });
    }
    if (stayAccommodation.taxCents > 0) {
      // Added-on-top rate-engine taxes; these replace the flat city-tax line below.
      items.push({
        description: labels.kinds.city_tax,
        kind: "city_tax",
        quantity: 1,
        unit_price_gross_cents: stayAccommodation.taxCents,
        tax_rate_percent: rateFor("city_tax", rates),
        line_gross_cents: lineGrossCents(1, stayAccommodation.taxCents),
        sort_order: items.length,
      });
    }
  } else {
    // Fallback: static room-category base price across the whole stay.
    const unitGross = category?.base_price_cents ?? 0;
    items.push({
      description: [
        labels.kinds.accommodation,
        room?.number ? `${room.number}` : null,
        formatHotelDateRange(reservation.check_in, reservation.check_out, lang),
      ]
        .filter(Boolean)
        .join(" · "),
      kind: "accommodation",
      quantity: nights,
      unit_price_gross_cents: unitGross,
      tax_rate_percent: accommodationRate,
      line_gross_cents: lineGrossCents(nights, unitGross),
      sort_order: 0,
    });
  }

  // City tax (Ortstaxe). Skipped only when the pricing itself already carries
  // add-on taxes (rate-engine tax rules). A confirmed pricing WITHOUT taxes
  // used to suppress it too, so every reservation priced through the modern
  // path was invoiced without Ortstaxe.
  const cityTaxItem = buildCityTaxItem(hotel, reservation, nights, items, rates, labels.kinds.city_tax, stayAccommodation
    ? stayAccommodation.taxCents
    : (confirmedPricing?.nights.reduce((sum, night) => sum + night.tax_cents, 0) ?? 0),
    await loadRoomCityTax(supabase, hotel.id, (reservation as { room_id?: string | null }).room_id));
  if (cityTaxItem) items.push(cityTaxItem);

  // Folio extras (minibar, restaurant, POS room charges…) go on the same
  // invoice; before this only the room was ever invoiced.
  const { extras, alreadyInvoiced, incomplete } = await loadFolioExtraItems(supabase, hotel.id, reservation.id, items.length);
  if (incomplete) {
    const lang = await getAppLanguage();
    actionError(returnTo, lang === "de" ? "Foliodaten unvollständig. Rechnung nicht erstellt." : lang === "tr" ? "Folyo verileri eksik. Fatura oluşturulmadı." : "Incomplete folio data. Invoice not created.");
  }
  // A follow-up invoice (the stay is already on a draft or issued invoice)
  // bills only the extras posted since — never the room a second time.
  if (alreadyInvoiced) {
    if (!extras.length) actionError(returnTo, labels.nothingNewToInvoice);
    items.splice(0, items.length);
  }

  // Header + items are created in ONE transaction AND under one operation key:
  // a retry of the same logical request replays the original invoice instead of
  // creating a duplicate, and a concurrent duplicate is serialized server-side.
  const header = {
    type: "invoice",
    currency: hotel.currency,
    bill_to_name: recipient.name || null,
    bill_to_address: recipient.address,
    bill_to_tax_id: recipient.taxId,
  };
  const allItems = [...items, ...extras];
  const requestKey = validIdempotencyKey(formString(formData, "idempotency_key"));
  const createDraft = (lines: typeof allItems) =>
    (supabase as any).rpc("create_reservation_invoice_atomic", {
      p_hotel_id: hotel.id,
      p_reservation_id: reservation.id,
      p_header: header,
      p_items: lines,
      p_idempotency_key: requestKey ?? stableOperationKey("resinv", [reservation.id, JSON.stringify(lines)]),
    });
  const { data: rpcResult, error: rpcError } = await createDraft(allItems);
  const invoiceId = (rpcResult as { invoice_id?: string } | null)?.invoice_id;
  if (rpcError || !invoiceId) actionError(returnTo, toSafeErrorMessage(rpcError));

  await recomputeDraftTotals(invoiceId as string, hotel.id);
  revalidateInvoices(invoiceId as string);
  redirect(returnTo.startsWith("/reception?") ? `${returnTo}&invoice=${invoiceId}` : detailPath(invoiceId as string));
}

export async function createStandaloneInvoice(formData: FormData) {
  const hotel = await currentHotel();
  await authorizeInvoice(hotel.id, "invoice.create_draft");
  const parsed = createStandaloneInvoiceSchema.safeParse({
    bill_to_name: formString(formData, "bill_to_name"),
    bill_to_address: formString(formData, "bill_to_address"),
    bill_to_tax_id: formString(formData, "bill_to_tax_id"),
  });
  if (!parsed.success)
    actionError(
      listPath,
      parsed.error.issues[0]?.message ?? "Invalid recipient.",
    );
  const supabase = await createClient();
  const { data: invoice, error } = await supabase
    .from("invoices")
    .insert({
      hotel_id: hotel.id,
      type: "invoice",
      status: "draft",
      currency: hotel.currency,
      bill_to_name: parsed.data.bill_to_name,
      bill_to_address: parsed.data.bill_to_address,
      bill_to_tax_id: parsed.data.bill_to_tax_id,
    })
    .select("id")
    .single();
  if (error || !invoice)
    actionError(listPath, error?.message ?? "Could not create invoice.");
  revalidateInvoices(invoice.id);
  redirect(detailPath(invoice.id));
}

export async function updateInvoiceRecipient(formData: FormData) {
  const returnTo = safeRedirectPath(formString(formData,"return_to"),listPath);
  const hotel = await currentHotel(returnTo);
  await authorizeInvoice(hotel.id, "invoice.edit_draft",returnTo);
  const parsed = updateRecipientSchema.safeParse({
    invoice_id: formString(formData, "invoice_id"),
    bill_to_name: formString(formData, "bill_to_name"),
    bill_to_address: formString(formData, "bill_to_address"),
    bill_to_tax_id: formString(formData, "bill_to_tax_id"),
    notes: formString(formData, "notes"),
  });
  if (!parsed.success)
    actionError(
      returnTo,
      parsed.error.issues[0]?.message ?? "Invalid recipient.",
    );
  const path = safeRedirectPath(formString(formData,"return_to"),detailPath(parsed.data.invoice_id));
  await ensureDraft(parsed.data.invoice_id, hotel.id, path);
  const supabase = await createClient();
  const { error } = await supabase
    .from("invoices")
    .update({
      bill_to_name: parsed.data.bill_to_name,
      bill_to_address: parsed.data.bill_to_address,
      bill_to_tax_id: parsed.data.bill_to_tax_id,
      notes: parsed.data.notes,
    })
    .eq("id", parsed.data.invoice_id)
    .eq("hotel_id", hotel.id);
  if (error)
    actionError(path, describeDbError(error, "Could not save recipient."));
  revalidateInvoices(parsed.data.invoice_id);
  redirect(path);
}

export async function addInvoiceItem(formData: FormData) {
  const hotel = await currentHotel();
  await authorizeInvoice(hotel.id, "invoice.edit_draft");
  const parsed = invoiceItemSchema.safeParse({
    invoice_id: formString(formData, "invoice_id"),
    description: formString(formData, "description"),
    kind: formString(formData, "kind"),
    quantity: formString(formData, "quantity"),
    unit_price_gross_cents: formString(formData, "unit_price_gross_cents"),
    tax_rate_percent: formString(formData, "tax_rate_percent") || "0",
  });
  if (!parsed.success)
    actionError(listPath, parsed.error.issues[0]?.message ?? "Invalid item.");
  const path = detailPath(parsed.data.invoice_id);
  await ensureDraft(parsed.data.invoice_id, hotel.id, path);
  // Re-snapshot the rate from the configured tax_rates by kind (never hardcoded).
  const rates = await loadTaxRates(hotel.id);
  const taxRate = rateFor(parsed.data.kind, rates);
  const supabase = await createClient();
  const { error } = await supabase.from("invoice_items").insert({
    invoice_id: parsed.data.invoice_id,
    hotel_id: hotel.id,
    description: parsed.data.description,
    kind: parsed.data.kind,
    quantity: parsed.data.quantity,
    unit_price_gross_cents: parsed.data.unit_price_gross_cents,
    tax_rate_percent: taxRate,
    line_gross_cents: lineGrossCents(
      parsed.data.quantity,
      parsed.data.unit_price_gross_cents,
    ),
    sort_order: 100,
  });
  if (error) actionError(path, describeDbError(error, "Could not add item."));
  await recomputeDraftTotals(parsed.data.invoice_id, hotel.id);
  revalidateInvoices(parsed.data.invoice_id);
  redirect(path);
}

export async function addInvoiceItemFromProduct(formData: FormData) {
  const hotel = await currentHotel();
  await authorizeInvoice(hotel.id, "invoice.edit_draft");
  const parsed = invoiceItemFromProductSchema.safeParse({
    invoice_id: formString(formData, "invoice_id"),
    product_id: formString(formData, "product_id"),
    quantity: formString(formData, "quantity") || "1",
  });
  if (!parsed.success)
    actionError(
      listPath,
      parsed.error.issues[0]?.message ?? "Invalid product.",
    );
  const path = detailPath(parsed.data.invoice_id);
  await ensureDraft(parsed.data.invoice_id, hotel.id, path);
  const supabase = await createClient();
  const { data: product, error: productError } = await (
    supabase.from("products") as any
  )
    .select(
      "name, code, kind, unit_price_gross_cents, price_gross_cents, revenue_codes(kind, tax_rates(rate_percent))",
    )
    .eq("id", parsed.data.product_id)
    .eq("hotel_id", hotel.id)
    .maybeSingle();
  if (productError) actionError(path, productError.message);
  if (!product) actionError(path, "Product not found.");
  const rates = await loadTaxRates(hotel.id);
  const revenueCode = (product as any).revenue_codes as {
    kind?: string | null;
    tax_rates?: { rate_percent?: number | null } | null;
  } | null;
  const revenueKind = revenueCode?.kind ?? product.kind;
  const itemKind = (
    ["accommodation", "food", "city_tax"].includes(revenueKind)
      ? revenueKind
      : "extra"
  ) as InvoiceItemKind;
  const taxRate = Number(
    revenueCode?.tax_rates?.rate_percent ?? rateFor(itemKind, rates),
  );
  const description = [product.code, product.name].filter(Boolean).join(" · ");
  const unitGross = Number(
    (product as any).price_gross_cents ?? product.unit_price_gross_cents ?? 0,
  );
  const { error } = await supabase.from("invoice_items").insert({
    invoice_id: parsed.data.invoice_id,
    hotel_id: hotel.id,
    description,
    kind: itemKind,
    quantity: parsed.data.quantity,
    unit_price_gross_cents: unitGross,
    tax_rate_percent: taxRate,
    line_gross_cents: lineGrossCents(parsed.data.quantity, unitGross),
    sort_order: 50,
  });
  if (error)
    actionError(path, describeDbError(error, "Could not add product."));
  await recomputeDraftTotals(parsed.data.invoice_id, hotel.id);
  revalidateInvoices(parsed.data.invoice_id);
  redirect(path);
}

export async function updateInvoiceItem(formData: FormData) {
  const hotel = await currentHotel();
  await authorizeInvoice(hotel.id, "invoice.edit_draft");
  const parsed = updateInvoiceItemSchema.safeParse({
    item_id: formString(formData, "item_id"),
    invoice_id: formString(formData, "invoice_id"),
    description: formString(formData, "description"),
    kind: formString(formData, "kind"),
    quantity: formString(formData, "quantity"),
    unit_price_gross_cents: formString(formData, "unit_price_gross_cents"),
    tax_rate_percent: formString(formData, "tax_rate_percent") || "0",
  });
  if (!parsed.success)
    actionError(listPath, parsed.error.issues[0]?.message ?? "Invalid item.");
  const path = detailPath(parsed.data.invoice_id);
  await ensureDraft(parsed.data.invoice_id, hotel.id, path);
  const rates = await loadTaxRates(hotel.id);
  const taxRate = rateFor(parsed.data.kind, rates);
  const supabase = await createClient();
  const { error } = await supabase
    .from("invoice_items")
    .update({
      description: parsed.data.description,
      kind: parsed.data.kind,
      quantity: parsed.data.quantity,
      unit_price_gross_cents: parsed.data.unit_price_gross_cents,
      tax_rate_percent: taxRate,
      line_gross_cents: lineGrossCents(
        parsed.data.quantity,
        parsed.data.unit_price_gross_cents,
      ),
    })
    .eq("id", parsed.data.item_id)
    .eq("invoice_id", parsed.data.invoice_id)
    .eq("hotel_id", hotel.id);
  if (error)
    actionError(path, describeDbError(error, "Could not update item."));
  await recomputeDraftTotals(parsed.data.invoice_id, hotel.id);
  revalidateInvoices(parsed.data.invoice_id);
  redirect(path);
}

export async function deleteInvoiceItem(formData: FormData) {
  const hotel = await currentHotel();
  await authorizeInvoice(hotel.id, "invoice.edit_draft");
  const parsed = invoiceItemDeleteSchema.safeParse({
    invoice_id: formString(formData, "invoice_id"),
    item_id: formString(formData, "item_id"),
  });
  if (!parsed.success) actionError(listPath, "Invalid item.");
  const path = detailPath(parsed.data.invoice_id);
  await ensureDraft(parsed.data.invoice_id, hotel.id, path);
  const supabase = await createClient();
  const { error } = await supabase
    .from("invoice_items")
    .delete()
    .eq("id", parsed.data.item_id)
    .eq("invoice_id", parsed.data.invoice_id)
    .eq("hotel_id", hotel.id);
  if (error)
    actionError(path, describeDbError(error, "Could not remove item."));
  await recomputeDraftTotals(parsed.data.invoice_id, hotel.id);
  revalidateInvoices(parsed.data.invoice_id);
  redirect(path);
}

export async function deleteInvoiceDraft(formData: FormData) {
  const hotel = await currentHotel();
  await authorizeInvoice(hotel.id, "invoice.edit_draft");
  const parsed = invoiceIdSchema.safeParse({
    invoice_id: formString(formData, "invoice_id"),
  });
  if (!parsed.success) actionError(listPath, "Invalid invoice.");
  const path = detailPath(parsed.data.invoice_id);
  await ensureDraft(parsed.data.invoice_id, hotel.id, path);
  const supabase = await createClient();
  const { error } = await supabase
    .from("invoices")
    .delete()
    .eq("id", parsed.data.invoice_id)
    .eq("hotel_id", hotel.id);
  if (error)
    actionError(path, describeDbError(error, "Could not delete draft."));
  revalidateInvoices(parsed.data.invoice_id);
  redirect(listPath);
}

export async function issueInvoice(formData: FormData) {
  const returnTo = safeRedirectPath(formString(formData,"return_to"),listPath);
  const hotel = await currentHotel(returnTo);
  await authorizeInvoice(hotel.id, "invoice.issue",returnTo);
  const parsed = invoiceIdSchema.safeParse({
    invoice_id: formString(formData, "invoice_id"),
  });
  if (!parsed.success) actionError(listPath, "Invalid invoice.");
  const path = safeRedirectPath(formString(formData,"return_to"),detailPath(parsed.data.invoice_id));
  const supabase = await createClient();
  // Stable per-render idempotency key: a double click / retry replays the same
  // issuance (same invoice number) instead of consuming a second number.
  const idempotencyKey = formString(formData, "idempotency_key");
  const outcome = await issueInvoiceTransaction(supabase, {
    invoiceId: parsed.data.invoice_id,
    idempotencyKey,
  });
  if (outcome.kind !== "ok") actionError(path, invoiceOutcomeMessage(outcome));
  revalidateInvoices(parsed.data.invoice_id);
  redirect(path);
}

export async function cancelInvoice(formData: FormData) {
  const hotel = await currentHotel();
  await authorizeInvoice(hotel.id, "invoice.credit");
  const parsed = invoiceIdSchema.safeParse({
    invoice_id: formString(formData, "invoice_id"),
  });
  if (!parsed.success) actionError(listPath, "Invalid invoice.");
  const path = detailPath(parsed.data.invoice_id);
  const supabase = await createClient();
  const idempotencyKey = formString(formData, "idempotency_key");
  const outcome = await createCreditNoteTransaction(supabase, {
    invoiceId: parsed.data.invoice_id,
    idempotencyKey,
  });
  if (outcome.kind !== "ok") actionError(path, invoiceOutcomeMessage(outcome));
  revalidateInvoices(parsed.data.invoice_id);
  // Send the user to the resulting credit note.
  redirect(detailPath(outcome.creditNoteId));
}

export async function bulkCreateInvoices(formData: FormData) {
  const hotel = await currentHotel("/invoices/bulk-create");
  await authorizeInvoice(
    hotel.id,
    "invoice.create_draft",
    "/invoices/bulk-create",
  );
  const ids = formData.getAll("reservation_id").map(String).filter(Boolean);
  if (!ids.length)
    actionError("/invoices/bulk-create", "Select at least one reservation.");
  const supabase = await createClient();
  // ONE batch operation id for the whole selection, with a stable child key per
  // reservation. Retrying the same selection replays the reservations that
  // already completed and continues safely with the remaining ones.
  const batchKey =
    validIdempotencyKey(formString(formData, "batch_key")) ??
    stableOperationKey("bulkinv", [[...ids].sort().join(",")]);
  for (const reservationId of ids) {
    const { data: existing, error: existingError } = await supabase
      .from("invoices")
      .select("id")
      .eq("hotel_id", hotel.id)
      .eq("reservation_id", reservationId)
      .neq("type", "credit_note")
      .limit(1);
    if (existingError) actionError("/invoices/bulk-create", toSafeErrorMessage(existingError));
    if (existing?.length) continue;
    await createDraftInvoiceForReservation(
      hotel,
      reservationId,
      "/invoices/bulk-create",
      `${batchKey}:${reservationId}`,
    );
  }
  revalidateInvoices();
  redirect("/invoices?filter=draft");
}

/**
 * Ortstaxe settings of the Objekt the room belongs to (Ferienwohnungen), or
 * null for a hotel room / before the migrations.
 */
async function loadRoomCityTax(supabase: any, hotelId: string, roomId: string | null | undefined): Promise<PropertyCityTax | null> {
  if (!roomId) return null;
  const { data: room, error } = await supabase.from("rooms").select("vr_property_id").eq("hotel_id", hotelId).eq("id", roomId).maybeSingle();
  if (error || !room?.vr_property_id) return null;
  const properties = () => supabase.from("vr_properties" as never) as any;
  let { data, error: propertyError } = await properties()
    .select("city_tax_cents, city_tax_mode, city_tax_percent")
    .eq("hotel_id", hotelId)
    .eq("id", room.vr_property_id)
    .maybeSingle();
  // Phase-5 columns not migrated yet: the per-person amount alone.
  if (propertyError) ({ data, error: propertyError } = await properties().select("city_tax_cents").eq("hotel_id", hotelId).eq("id", room.vr_property_id).maybeSingle());
  return propertyError ? null : (data ?? null);
}

/**
 * The Ortstaxe / city-tax invoice line for a stay (see lib/city-tax). Omitted
 * when the pricing already carries add-on taxes, so it is never billed twice.
 */
function buildCityTaxItem(
  hotel: { city_tax_cents?: number | null; settings?: unknown },
  reservation: { adults?: number | null; children?: number | null },
  nights: number,
  items: { kind: string; line_gross_cents: number; tax_rate_percent: number }[],
  rates: Parameters<typeof rateFor>[1],
  description: string,
  pricingTaxCents: number,
  propertyCityTax: PropertyCityTax | null = null,
) {
  if (pricingTaxCents > 0) return null;
  const accommodationNetCents = items
    .filter((item) => item.kind === "accommodation")
    .reduce((sum, item) => sum + netFromGross(item.line_gross_cents, item.tax_rate_percent), 0);
  // An apartment in another municipality pays that municipality's Ortstaxe.
  const cityTax = computeCityTax(applyPropertyCityTax(readCityTaxPolicy(hotel), propertyCityTax), {
    adults: reservation.adults ?? 0,
    children: reservation.children ?? 0,
    nights,
    accommodationNetCents,
  });
  if (!cityTax) return null;
  return {
    description,
    kind: "city_tax" as const,
    quantity: cityTax.quantity,
    unit_price_gross_cents: cityTax.unitCents,
    tax_rate_percent: rateFor("city_tax", rates),
    line_gross_cents: lineGrossCents(cityTax.quantity, cityTax.unitCents),
    sort_order: items.length,
  };
}

type CurrentHotel = Awaited<ReturnType<typeof currentHotel>>;
async function createDraftInvoiceForReservation(
  hotel: CurrentHotel,
  reservationId: string,
  errorPath: string,
  operationKey: string,
) {
  const supabase = await createClient();
  const { data: reservation, error } = await supabase
    .from("reservations")
    .select(
      "id, hotel_id, room_id, check_in, check_out, adults, children, rooms(number, room_categories(name, base_price_cents)), guests(first_name, last_name, company_name, tax_id, billing_address, address_line, city, zip, country)",
    )
    .eq("id", reservationId)
    .eq("hotel_id", hotel.id)
    .maybeSingle();
  if (error) actionError(errorPath, error.message);
  if (!reservation) actionError(errorPath, "Reservation not found.");
  const r = reservation as Record<string, unknown>;
  const room = (r.rooms ?? null) as {
    number?: string;
    room_categories?: {
      name?: string;
      base_price_cents?: number | null;
    } | null;
  } | null;
  const category = room?.room_categories ?? null;
  const recipient = recipientFromGuest(
    (r.guests ?? null) as Record<string, unknown> | null,
  );
  const stayNights = nightsBetween(reservation.check_in, reservation.check_out);
  const rates = await loadTaxRates(hotel.id);
  const lang = (hotel.default_language ?? "de") as AppLanguage;
  const labels = getInvoiceStrings(lang);
  const accommodationRate = rateFor("accommodation", rates);
  // The agreed (confirmed) price wins over the category base price — bulk
  // invoicing used to bill the static base price even for priced stays.
  const confirmedPricing = await loadConfirmedReservationPricing(supabase, hotel.id, reservation.id);
  const unitGross = category?.base_price_cents ?? 0;
  const items: any[] = confirmedPricing
    ? confirmedPricing.nights.map((night, index) => ({
        description: [labels.kinds.accommodation, room?.number ? `${room.number}` : null, formatHotelDate(night.stay_date, lang)].filter(Boolean).join(" · "),
        kind: "accommodation",
        quantity: 1,
        unit_price_gross_cents: night.final_cents,
        tax_rate_percent: accommodationRate,
        line_gross_cents: lineGrossCents(1, night.final_cents),
        sort_order: index,
      }))
    : [
        {
          description: [
            labels.kinds.accommodation,
            room?.number ? `${room.number}` : null,
            formatHotelDateRange(reservation.check_in, reservation.check_out, lang),
          ]
            .filter(Boolean)
            .join(" · "),
          kind: "accommodation",
          quantity: stayNights,
          unit_price_gross_cents: unitGross,
          tax_rate_percent: accommodationRate,
          line_gross_cents: lineGrossCents(stayNights, unitGross),
          sort_order: 0,
        },
      ];
  const cityTaxItem = buildCityTaxItem(
    hotel,
    reservation,
    stayNights,
    items,
    rates,
    labels.kinds.city_tax,
    confirmedPricing?.nights.reduce((sum, night) => sum + night.tax_cents, 0) ?? 0,
    await loadRoomCityTax(supabase, hotel.id, (reservation as { room_id?: string | null }).room_id),
  );
  if (cityTaxItem) items.push(cityTaxItem);
  const { extras, alreadyInvoiced, incomplete } = await loadFolioExtraItems(supabase, hotel.id, reservation.id, items.length);
  if (incomplete) {
    const lang = await getAppLanguage();
    actionError(errorPath, lang === "de" ? "Foliodaten unvollständig. Rechnung nicht erstellt." : lang === "tr" ? "Folyo verileri eksik. Fatura oluşturulmadı." : "Incomplete folio data. Invoice not created.");
  }
  if (alreadyInvoiced) actionError(errorPath, labels.nothingNewToInvoice);
  // Header + items in ONE transaction and under one operation key: a failure
  // leaves zero header rows and zero item rows, and retrying the batch replays
  // the reservations that already completed instead of duplicating them.
  const createDraft = (lines: unknown[], key: string) =>
    (supabase as any).rpc("create_reservation_invoice_atomic", {
      p_hotel_id: hotel.id,
      p_reservation_id: reservation.id,
      p_header: {
        type: "invoice",
        currency: hotel.currency,
        bill_to_name: recipient.name || null,
        bill_to_address: recipient.address,
        bill_to_tax_id: recipient.taxId,
      },
      p_items: lines,
      p_idempotency_key: key,
    });
  const { data: rpcResult, error: rpcError } = await createDraft([...items, ...extras], operationKey);
  const invoiceId = (rpcResult as { invoice_id?: string } | null)?.invoice_id;
  if (rpcError || !invoiceId) actionError(errorPath, toSafeErrorMessage(rpcError));
  await recomputeDraftTotals(invoiceId, hotel.id);
  return invoiceId;
}
