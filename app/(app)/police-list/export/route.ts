import { NextResponse, type NextRequest } from "next/server";
import { getCurrentMembership, requireUser } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/permissions";
import { hotelToday } from "@/lib/front-office/metrics";
import { buildCsvContent } from "@/lib/front-office/csv";
import { KBS_CSV_HEADER, kbsCsvRows } from "@/lib/kbs/police-list";
import { createClient } from "@/lib/supabase/server";
import { loadKbsLists } from "@/server/kbs/service";

// CSV export of the KBS lists (arrivals, departures, in house) for one date.
// Identity documents are personal data: same permission gate as the page.
export async function GET(request: NextRequest) {
  const user = await requireUser();
  const membership = await getCurrentMembership(user.id);
  if (!membership) return new NextResponse("Not found", { status: 404 });
  if (!hasPermission(membership.role, "reservation.check_in")) return new NextResponse("Forbidden", { status: 403 });
  const hotel = membership.hotel;
  const param = request.nextUrl.searchParams.get("date") ?? "";
  const date = /^\d{4}-\d{2}-\d{2}$/.test(param) ? param : hotelToday(hotel.timezone);
  const supabase = await createClient();
  const { lists, error } = await loadKbsLists(supabase, hotel.id, date);
  if (error) return new NextResponse("Could not load the list", { status: 500 });
  const csv = buildCsvContent(KBS_CSV_HEADER, [
    ...kbsCsvRows(lists.arrivals, "arrival"),
    ...kbsCsvRows(lists.departures, "departure"),
    ...kbsCsvRows(lists.inHouse, "in_house"),
  ]);
  // BOM so Excel opens Turkish characters correctly.
  return new NextResponse(`﻿${csv}\n`, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="kbs-${date}.csv"`,
      "cache-control": "no-store",
    },
  });
}
