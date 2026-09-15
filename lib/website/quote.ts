// The authoritative booking quote.
//
// Prices come from the PMS rate engine (via lib/booking/search.ts) and the
// hotel's configured extras — never from the browser. This module only ASSEMBLES
// the server-computed parts into the totals the guest sees, so the summary, the
// confirmation page, the stored snapshot and the e-mail all show one number
// produced by one code path.
//
// Occupancy model: adults/children describe ONE room; booking several rooms
// repeats that party per room, which is how the rate engine prices a room.

import type { BookingOption } from "@/lib/booking/search";
import type { ExtraLine } from "@/lib/website/extras";
import { paymentSplit, type PaymentMode, type PaymentStatus } from "@/lib/website/payment";

export type QuoteRoomLine = {
  roomTypeId: string;
  ratePlanId: string;
  roomLabel: string;
  rateLabel: string;
  boardLabel: string | null;
  rooms: number;
  nights: number;
  adults: number;
  childAges: number[];
  unitTotalCents: number;
  totalCents: number;
  taxCents: number;
  refundable: boolean;
};

export type BookingQuote = {
  currency: string;
  nights: number;
  rooms: number;
  adults: number;
  childAges: number[];
  room: QuoteRoomLine;
  extras: ExtraLine[];
  roomsTotalCents: number;
  extrasTotalCents: number;
  taxCents: number;
  totalCents: number;
  payment: { mode: PaymentMode; dueNowCents: number; dueAtHotelCents: number; status: PaymentStatus };
};

export function buildQuote({
  option,
  rooms,
  adults,
  childAges,
  extras,
  paymentMode,
  depositPercent = 0,
  currency,
}: {
  option: BookingOption;
  rooms: number;
  adults: number;
  childAges: number[];
  extras: ExtraLine[];
  paymentMode: PaymentMode;
  depositPercent?: number;
  currency?: string;
}): BookingQuote {
  const roomCount = Math.max(1, Math.round(rooms));
  const roomsTotal = option.totalCents * roomCount;
  const extrasTotal = extras.reduce((sum, line) => sum + line.totalCents, 0);
  const total = roomsTotal + extrasTotal;
  const split = paymentSplit(total, paymentMode, { depositPercent });
  return {
    currency: option.currency || currency || "EUR",
    nights: option.nights,
    rooms: roomCount,
    adults,
    childAges,
    room: {
      roomTypeId: option.roomTypeId,
      ratePlanId: option.ratePlanId,
      roomLabel: option.roomTypeName,
      rateLabel: option.ratePlanName,
      boardLabel: option.boardName ?? option.mealPlan ?? null,
      rooms: roomCount,
      nights: option.nights,
      adults,
      childAges,
      unitTotalCents: option.totalCents,
      totalCents: roomsTotal,
      taxCents: option.taxCents * roomCount,
      refundable: option.refundable,
    },
    extras,
    roomsTotalCents: roomsTotal,
    extrasTotalCents: extrasTotal,
    // Taxes are already INSIDE the rate-engine total; reported separately so the
    // guest sees what is included and never meets a surprise at the last step.
    taxCents: option.taxCents * roomCount,
    totalCents: total,
    payment: {
      mode: paymentMode,
      dueNowCents: split.dueNowCents,
      dueAtHotelCents: split.dueAtHotelCents,
      status: split.status,
    },
  };
}

/** Per-night average for the "from €x / night" style labels. */
export function averageNightlyCents(quote: Pick<BookingQuote, "roomsTotalCents" | "nights" | "rooms">): number {
  const divisor = Math.max(1, quote.nights) * Math.max(1, quote.rooms);
  return Math.round(quote.roomsTotalCents / divisor);
}
