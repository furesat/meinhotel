/* eslint-disable @typescript-eslint/no-explicit-any */
// Booking-engine availability + price search. For every rate-engine room type
// (bridged to inventory categories) × active rate plan it computes:
//   - sellable rooms per night via the Google-ARI snapshot builder
//   - the total stay price via the rate engine quote (board supplements,
//     child pricing, promotions, taxes)
// and returns the sellable options, honoring the hotel's live online settings.

import { rateEngineNightToAutomaticInput, type AutomaticNightInput } from "@/lib/reservation-pricing/calculate";
import { fetchAllRows } from "@/lib/supabase/fetch-all";
import { buildAriSnapshot } from "@/lib/google-hotels/ari";
import { fetchInventoryReservations } from "@/lib/booking/reservation-inventory";
import { outOfOrderRangesByRoom, type RoomBlock } from "@/lib/housekeeping/room-blocks";
import { calculateQuote } from "@/lib/rate-engine/calculateQuote";
import type { OnlineBookingSettings } from "@/lib/booking/settings";

export type BookingSearchInput = {
  checkIn: string;
  checkOut: string;
  adults: number;
  childAges: number[];
};

/**
 * Agency-private price lists never leak: a rate plan tied to an agency is
 * sellable only in that agency's context; a generic plan (no agency) sells on
 * every channel. This single rule drives the booking engine, the ARI feed and
 * the PMS folio pricing — pick the agency, its prices flow automatically.
 */
export function planAvailableForAgency(
  planAgencyId: string | null | undefined,
  contextAgencyId: string | null | undefined,
): boolean {
  if (!planAgencyId) return true;
  return Boolean(contextAgencyId) && planAgencyId === contextAgencyId;
}

export type BookingOption = {
  roomTypeId: string;
  roomTypeName: string;
  ratePlanId: string;
  ratePlanCode: string;
  ratePlanName: string;
  mealPlan: string;
  boardName: string | null;
  availableRooms: number;
  nights: number;
  totalCents: number;
  currency: string;
  taxCents: number;
  /** The same total night by night; it becomes the price of the PMS reservation. */
  nightly: AutomaticNightInput[];
  refundable: boolean;
  /** Free-text policy of the rate plan, shown before the guest pays. */
  cancellationPolicy: string | null;
};

export async function searchBookingOptions(
  db: any,
  hotel: { id: string; currency: string },
  online: OnlineBookingSettings,
  input: BookingSearchInput,
): Promise<BookingOption[]> {
  const [roomTypesRes, categoriesRes, roomsRes, reservations, plansRes, ratesRes, bandsRes, childRulesRes, promoRes, taxRes, boardsRes, blocksRes] =
    await Promise.all([
      db.from("room_types").select("*").eq("hotel_id", hotel.id).eq("active", true),
      db.from("room_categories").select("id, room_type_id").eq("hotel_id", hotel.id),
      db.from("rooms").select("id, category_id, housekeeping_status").eq("hotel_id", hotel.id),
      fetchInventoryReservations(db, hotel.id, input.checkIn, input.checkOut),
      db.from("rate_plans").select("*").eq("hotel_id", hotel.id).eq("active", true),
      fetchAllRows<any>((from, to) => db
        .from("rate_calendar")
        .select("*")
        .eq("hotel_id", hotel.id)
        .gte("date", input.checkIn)
        .lt("date", input.checkOut)
        .order("id")
        .range(from, to)),
      db.from("age_bands").select("*").eq("hotel_id", hotel.id).order("sort_order"),
      db.from("child_pricing_rules").select("*").eq("hotel_id", hotel.id).eq("active", true),
      db.from("promotion_rules").select("*").eq("hotel_id", hotel.id).eq("active", true),
      db.from("tax_rules").select("*").eq("hotel_id", hotel.id).eq("active", true),
      db.from("board_types").select("id, name").eq("hotel_id", hotel.id),
      // Out-of-order periods; a missing table (migration pending) reads as none.
      db
        .from("room_blocks")
        .select("room_id, start_date, end_date, kind, released_at")
        .eq("hotel_id", hotel.id)
        .is("released_at", null)
        .lt("start_date", input.checkOut)
        .gt("end_date", input.checkIn),
    ]);
  const blockRanges = outOfOrderRangesByRoom((blocksRes.data ?? []) as RoomBlock[]);

  const roomTypes = (roomTypesRes.data ?? []) as any[];
  const categories = (categoriesRes.data ?? []) as any[];
  const rooms = ((roomsRes.data ?? []) as any[]).map((room) => ({
    id: room.id as string,
    categoryId: (room.category_id ?? null) as string | null,
    outOfOrder: room.housekeeping_status === "out_of_order",
    blockedRanges: blockRanges.get(room.id) ?? [],
  }));
  const plans = (plansRes.data ?? []) as any[];
  const rateRows = (ratesRes.data ?? []) as any[];
  const boards = (boardsRes.data ?? []) as any[];
  const boardName = (id: string | null) => boards.find((b) => b.id === id)?.name ?? null;
  const children = input.childAges.map((age) => ({ age }));
  const nights = Math.round(
    (Date.parse(`${input.checkOut}T00:00:00Z`) - Date.parse(`${input.checkIn}T00:00:00Z`)) / 86_400_000,
  );

  const options: BookingOption[] = [];
  for (const roomType of roomTypes) {
    const categoryIds = categories.filter((c) => c.room_type_id === roomType.id).map((c) => c.id as string);
    if (!categoryIds.length) continue;
    for (const plan of plans) {
      // Booking engine sells in the online agency's context (Settings →
      // Online Reservation → agency): that agency's plans + generic plans.
      if (!planAvailableForAgency(plan.agency_id ?? null, online.onlineAgencyId)) continue;
      const planRates = rateRows.filter((r) => r.room_type_id === roomType.id && r.rate_plan_id === plan.id);
      if (planRates.length < nights) continue; // a night without a rate is not sellable
      const snapshot = buildAriSnapshot({
        roomType: { id: roomType.id, name: roomType.name, categoryIds },
        ratePlanId: plan.id,
        start: input.checkIn,
        endExclusive: input.checkOut,
        rooms,
        reservations,
        rateRows: planRates.map((r) => ({
          roomTypeId: r.room_type_id,
          ratePlanId: r.rate_plan_id,
          date: r.date,
          priceCents: r.base_price_cents,
          currency: r.currency,
          minStay: r.min_stay,
          maxStay: r.max_stay,
          closedToArrival: r.closed_to_arrival,
          closedToDeparture: r.closed_to_departure,
          stopSell: r.stop_sell,
          priority: r.priority,
        })),
      });
      const availableRooms = Math.min(...snapshot.days.map((d) => d.available));
      if (!snapshot.days.length || availableRooms < 1) continue;
      if (snapshot.days.some((d) => d.stopSell)) continue;
      let quote;
      try {
        quote = calculateQuote({
          input: {
            hotelId: hotel.id,
            roomTypeId: roomType.id,
            ratePlanId: plan.id,
            checkIn: input.checkIn,
            checkOut: input.checkOut,
            adults: input.adults,
            children,
          },
          roomType,
          ratePlan: plan,
          ageBands: bandsRes.data ?? [],
          rateCalendar: planRates,
          childPricingRules: childRulesRes.data ?? [],
          promotionRules: promoRes.data ?? [],
          taxRules: taxRes.data ?? [],
        });
      } catch {
        continue; // capacity overflow / unsupported model — not sellable for this party
      }
      if (!quote.available || quote.totalCents <= 0) continue;
      options.push({
        roomTypeId: roomType.id,
        roomTypeName: roomType.name,
        ratePlanId: plan.id,
        ratePlanCode: plan.code,
        ratePlanName: plan.name,
        mealPlan: plan.meal_plan,
        boardName: boardName(plan.board_type_id ?? null),
        availableRooms,
        nights,
        totalCents: quote.totalCents,
        currency: quote.currency || hotel.currency,
        taxCents: quote.taxCents,
        nightly: quote.nights.map(rateEngineNightToAutomaticInput),
        refundable: Boolean(plan.is_refundable),
        cancellationPolicy: (plan.cancellation_policy as string | null) ?? null,
      });
    }
  }

  options.sort((a, b) => {
    const aDefault = a.roomTypeId === online.defaultRoomTypeId ? 0 : 1;
    const bDefault = b.roomTypeId === online.defaultRoomTypeId ? 0 : 1;
    return aDefault - bDefault || a.totalCents - b.totalCents;
  });
  const cap = online.maxVisibleRooms != null && online.maxVisibleRooms > 0 ? online.maxVisibleRooms : options.length;
  return options.slice(0, cap);
}
