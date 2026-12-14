/* eslint-disable @typescript-eslint/no-explicit-any */
// Ferienwohnungen: public iCal feed of ONE apartment for channels (Airbnb,
// Booking.com, Vrbo …). GET /api/ical/<token>.ics — the 40-hex token is the
// only credential (vr_ical_exports), so it is compared exactly and nothing
// but busy date ranges is published: no names, no prices, no notes.

import { NextResponse, type NextRequest } from "next/server";
import { createServiceClient } from "@/lib/supabase/service";
import { buildIcalFeed } from "@/lib/vacation-rentals/ical";
import { addDays } from "@/lib/vacation-rentals/portfolio";
import { hotelToday } from "@/lib/front-office/metrics";

export const dynamic = "force-dynamic";

export async function GET(_request: NextRequest, context: { params: Promise<{ token: string }> }) {
  const { token: raw } = await context.params;
  const token = raw.replace(/\.ics$/i, "").toLowerCase();
  if (!/^[0-9a-f]{40}$/.test(token)) return new NextResponse("Not found", { status: 404 });
  const db = createServiceClient() as any;
  if (!db) return new NextResponse("Feed not available", { status: 503 });

  const { data: exportRow, error: exportError } = await db
    .from("vr_ical_exports")
    .select("hotel_id, room_id, rooms(number), hotels(timezone)")
    .eq("token", token)
    .maybeSingle();
  if (exportError) return new NextResponse("Feed not available", { status: 503, headers: { "cache-control": "no-store" } });
  if (!exportRow) return new NextResponse("Not found", { status: 404 });

  const today = hotelToday(exportRow.hotels?.timezone ?? "Europe/Vienna");
  const from = addDays(today, -30);
  const [reservations, blocks] = await Promise.all([
    db
      .from("reservations")
      .select("id, check_in, check_out", { count: "exact" })
      .eq("hotel_id", exportRow.hotel_id)
      .eq("room_id", exportRow.room_id)
      .in("status", ["inquiry", "confirmed", "checked_in"])
      .gt("check_out", from),
    db
      .from("room_blocks")
      .select("id, start_date, end_date", { count: "exact" })
      .eq("hotel_id", exportRow.hotel_id)
      .eq("room_id", exportRow.room_id)
      .is("released_at", null)
      .gt("end_date", from),
  ]);
  if ([reservations, blocks].some((result) => result.error || result.count !== (result.data?.length ?? 0))) {
    return new NextResponse("Feed not available", { status: 503, headers: { "cache-control": "no-store" } });
  }
  const ranges = [
    ...((reservations.data ?? []) as any[]).map((r) => ({ uid: `res-${r.id}`, start: r.check_in, end: r.check_out })),
    ...((blocks.data ?? []) as any[]).map((b) => ({ uid: `blk-${b.id}`, start: b.start_date, end: b.end_date })),
  ];
  const body = buildIcalFeed({
    calendarName: `MeinHotel ${exportRow.rooms?.number ?? ""}`.trim(),
    ranges,
    stampUtc: new Date().toISOString(),
  });
  return new NextResponse(body, {
    status: 200,
    headers: {
      "content-type": "text/calendar; charset=utf-8",
      "cache-control": "private, max-age=300",
      "x-robots-tag": "noindex",
    },
  });
}
