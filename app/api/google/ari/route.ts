/* eslint-disable @typescript-eslint/no-explicit-any */
// Google Hotel Center ARI feed (JSON shape of the OTA availability/rate data).
//
// GET /api/google/ari?hotel=<subdomain|uuid>&days=30
// Auth: Authorization: Bearer <GOOGLE_ARI_TOKEN>  (or ?token=)
//
// Emits, per room type × active rate plan, a per-date series of availability,
// price and restrictions built by lib/google-hotels/ari.ts. A Google Hotel
// Center integration (or any channel manager) can poll this and translate it
// into Transaction / OTA_HotelRateAmountNotifRQ messages.

import { NextResponse, type NextRequest } from "next/server";
import { createServiceClient } from "@/lib/supabase/service";
import { buildAriSnapshot, googleMealPlanCode } from "@/lib/google-hotels/ari";
import { readOnlineBookingSettings } from "@/lib/booking/settings";
import { planAvailableForAgency } from "@/lib/booking/search";
import { hotelToday } from "@/lib/front-office/metrics";

export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(request: NextRequest) {
  const expected = process.env.GOOGLE_ARI_TOKEN;
  if (!expected) return NextResponse.json({ error: "feed_disabled" }, { status: 404 });
  const provided =
    request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ??
    request.nextUrl.searchParams.get("token") ??
    "";
  if (provided !== expected) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const db = createServiceClient();
  if (!db) return NextResponse.json({ error: "service_not_configured" }, { status: 503 });

  const hotelParam = request.nextUrl.searchParams.get("hotel") ?? "";
  if (!hotelParam) return NextResponse.json({ error: "hotel_required" }, { status: 400 });
  const days = Math.min(90, Math.max(1, Number(request.nextUrl.searchParams.get("days") ?? "30") || 30));

  let hotel: any = null;
  if (UUID_RE.test(hotelParam)) {
    ({ data: hotel } = await db.from("hotels").select("id, name, currency, timezone, settings").eq("id", hotelParam).maybeSingle());
  }
  if (!hotel) {
    ({ data: hotel } = await db
      .from("hotels")
      .select("id, name, currency, timezone, settings")
      .eq("settings->hotelDefinition->profile->>subdomain", hotelParam)
      .limit(1)
      .maybeSingle());
  }
  if (!hotel) return NextResponse.json({ error: "hotel_not_found" }, { status: 404 });
  const online = readOnlineBookingSettings(hotel.settings);
  if (!online.enabled)
    return NextResponse.json({ error: "distribution_disabled" }, { status: 403 });

  const start = hotelToday(hotel.timezone);
  const endExclusive = new Date(Date.parse(`${start}T00:00:00Z`) + days * 86_400_000)
    .toISOString()
    .slice(0, 10);

  const [roomTypesRes, categoriesRes, roomsRes, reservationsRes, plansRes, ratesRes] = await Promise.all([
    db.from("room_types").select("id, name").eq("hotel_id", hotel.id).eq("active", true),
    db.from("room_categories").select("id, room_type_id").eq("hotel_id", hotel.id),
    db.from("rooms").select("id, category_id, housekeeping_status").eq("hotel_id", hotel.id),
    db
      .from("reservations")
      .select("rooms(category_id), status, check_in, check_out")
      .eq("hotel_id", hotel.id)
      .in("status", ["inquiry", "confirmed", "checked_in"])
      .lt("check_in", endExclusive)
      .gt("check_out", start),
    // select * so a schema without agency_id (migration pending) still works —
    // an absent column simply reads as undefined = generic plan.
    db.from("rate_plans").select("*").eq("hotel_id", hotel.id).eq("active", true),
    db.from("rate_calendar").select("*").eq("hotel_id", hotel.id).gte("date", start).lt("date", endExclusive),
  ]);

  const categories = (categoriesRes.data ?? []) as any[];
  const rooms = ((roomsRes.data ?? []) as any[]).map((room) => ({
    id: room.id as string,
    categoryId: (room.category_id ?? null) as string | null,
    outOfOrder: room.housekeeping_status === "out_of_order",
  }));
  const reservations = ((reservationsRes.data ?? []) as any[]).map((reservation) => ({
    roomCategoryId: (reservation.rooms?.category_id ?? null) as string | null,
    checkIn: reservation.check_in as string,
    checkOut: reservation.check_out as string,
    status: reservation.status as string,
  }));
  const rateRows = ((ratesRes.data ?? []) as any[]).map((row) => ({
    roomTypeId: row.room_type_id as string,
    ratePlanId: row.rate_plan_id as string,
    date: row.date as string,
    priceCents: row.base_price_cents as number,
    currency: row.currency as string,
    minStay: row.min_stay,
    maxStay: row.max_stay,
    closedToArrival: row.closed_to_arrival,
    closedToDeparture: row.closed_to_departure,
    stopSell: row.stop_sell,
    priority: row.priority,
  }));

  const snapshots = [];
  for (const roomType of (roomTypesRes.data ?? []) as any[]) {
    const categoryIds = categories.filter((c) => c.room_type_id === roomType.id).map((c) => c.id as string);
    if (!categoryIds.length) continue;
    for (const plan of (plansRes.data ?? []) as any[]) {
      if (!planAvailableForAgency(plan.agency_id ?? null, online.onlineAgencyId)) continue;
      const snapshot = buildAriSnapshot({
        roomType: { id: roomType.id, name: roomType.name, categoryIds },
        ratePlanId: plan.id,
        start,
        endExclusive,
        rooms,
        reservations,
        rateRows,
      });
      if (snapshot.days.every((d) => d.stopSell)) continue; // nothing sellable for this pair
      snapshots.push({
        roomTypeId: snapshot.roomTypeId,
        roomTypeName: snapshot.roomTypeName,
        ratePlanCode: plan.code,
        ratePlanName: plan.name,
        mealPlan: googleMealPlanCode(plan.meal_plan),
        refundable: Boolean(plan.is_refundable),
        days: snapshot.days,
      });
    }
  }

  return NextResponse.json({
    hotelId: hotel.id,
    hotelName: hotel.name,
    currency: hotel.currency,
    start,
    endExclusive,
    generatedAt: new Date().toISOString(),
    roomTypes: snapshots,
  });
}
