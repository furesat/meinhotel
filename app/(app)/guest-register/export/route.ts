import { NextResponse, type NextRequest } from "next/server";
import { getCurrentMembership, requireUser } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/permissions";
import { readCityTaxPolicy } from "@/lib/city-tax/city-tax";
import { buildCsvContent } from "@/lib/front-office/csv";
import { hotelToday } from "@/lib/front-office/metrics";
import { buildGuestRegister, GUEST_REGISTER_CSV_HEADER, guestRegisterCsvRows, monthPeriod } from "@/lib/meldewesen/guest-register";
import { createClient } from "@/lib/supabase/server";
import { loadRegisterCards } from "@/server/meldewesen/guest-register";

// CSV of the month's Gästeverzeichnis (for the municipality / tourism
// association). Identity data → same gate as the page.
export async function GET(request: NextRequest) {
  const user = await requireUser();
  const membership = await getCurrentMembership(user.id);
  if (!membership) return new NextResponse("Not found", { status: 404 });
  if (!hasPermission(membership.role, "reservation.check_in")) return new NextResponse("Forbidden", { status: 403 });
  const hotel = membership.hotel;
  const month = request.nextUrl.searchParams.get("month") ?? hotelToday(hotel.timezone).slice(0, 7);
  const period = monthPeriod(month) ?? monthPeriod(hotelToday(hotel.timezone).slice(0, 7))!;
  const supabase = await createClient();
  const { cards, error } = await loadRegisterCards(supabase, hotel.id, period);
  if (error) return new NextResponse("Could not load the register", { status: 500 });
  const summary = buildGuestRegister(cards, period, readCityTaxPolicy(hotel as { city_tax_cents?: number | null; settings?: unknown }));
  const csv = buildCsvContent(GUEST_REGISTER_CSV_HEADER, guestRegisterCsvRows(summary.rows));
  return new NextResponse(`﻿${csv}\n`, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="gaesteverzeichnis-${period.start.slice(0, 7)}.csv"`,
      "cache-control": "no-store",
    },
  });
}
