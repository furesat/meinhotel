import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentMembership, requireUser } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/permissions";
import { hotelToday } from "@/lib/front-office/metrics";
import { buildGuestExport } from "@/lib/guests/privacy-export";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

/** Everything stored about one guest, as a download (Art. 15 GDPR). */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireUser();
  const membership = await getCurrentMembership(user.id);
  if (!membership || !z.uuid().safeParse(id).success) return new NextResponse("Not found", { status: 404 });
  if (!hasPermission(membership.role, "guest.privacy")) return new NextResponse("Forbidden", { status: 403 });
  const hotel = membership.hotel;
  // The generated types predate several of these tables.
  const db = (await createClient()) as any; // eslint-disable-line @typescript-eslint/no-explicit-any

  const { data: guest, error: guestError } = await db.from("guests").select("*").eq("hotel_id", hotel.id).eq("id", id).maybeSingle();
  if (guestError) return new NextResponse("Export failed", { status: 500 });
  if (!guest) return new NextResponse("Not found", { status: 404 });

  const [primary, companion] = await Promise.all([
    db.from("reservations").select("id").eq("hotel_id", hotel.id).eq("primary_guest_id", id),
    db.from("reservation_occupants").select("reservation_id").eq("hotel_id", hotel.id).eq("guest_id", id),
  ]);
  const own: string[] = (primary.data ?? []).map((row: { id: string }) => row.id);
  const all = [...new Set([...own, ...(companion.data ?? []).map((row: { reservation_id: string }) => row.reservation_id)])];

  const [stays, cards, rooms, invoices] = await Promise.all([
    db.from("reservations").select("id, status, check_in, check_out, adults, children, primary_guest_id, notes, created_at").eq("hotel_id", hotel.id).in("id", all).order("check_in"),
    db.from("guest_cards").select("*").eq("hotel_id", hotel.id).eq("guest_profile_id", id),
    db.from("website_booking_rooms").select("booking_id").eq("hotel_id", hotel.id).in("reservation_id", own),
    db.from("invoices").select("invoice_number, type, status, issued_at, total_gross_cents, currency").eq("hotel_id", hotel.id).in("reservation_id", own),
  ]);
  const bookingIds = [...new Set((rooms.data ?? []).map((row: { booking_id: string }) => row.booking_id))];
  const bookings = await db.from("website_bookings").select("*").eq("hotel_id", hotel.id).in("id", bookingIds);
  // An incomplete answer to an access request is worse than none.
  if ([primary, companion, stays, cards, rooms, invoices, bookings].some((result) => result.error)) return new NextResponse("Export failed", { status: 500 });

  const body = buildGuestExport({
    hotelName: hotel.name,
    generatedOn: hotelToday(hotel.timezone),
    guest,
    // A companion's file must not carry the booker's notes.
    stays: (stays.data ?? []).map((row: Record<string, unknown>) => (row.primary_guest_id === id ? row : { ...row, notes: null })),
    registrationForms: cards.data ?? [],
    onlineBookings: bookings.data ?? [],
    invoices: invoices.data ?? [],
  });
  return new NextResponse(JSON.stringify(body, null, 2), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="gastdaten-${id.slice(0, 8)}.json"`,
      "Cache-Control": "private, no-store",
    },
  });
}
