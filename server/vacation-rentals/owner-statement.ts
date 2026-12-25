/* eslint-disable @typescript-eslint/no-explicit-any */
import { fetchAllByIds } from "@/lib/supabase/fetch-all";
import "server-only";

import { addDays } from "@/lib/vacation-rentals/portfolio";
import { accommodationByReservation, buildOwnerStatement, monthRange, OWNER_ENTRY_KINDS, type OwnerEntry, type StatementStay } from "@/lib/vacation-rentals/owner-statement";
import { loadOccupancy, type VrProperty } from "@/server/vacation-rentals/portfolio";

export async function loadOwnerStatement(supabase: any, hotelId: string, property: VrProperty, month: string) {
  const { from, to } = monthRange(month);
  const [roomsRes, occupancy, entriesRes] = await Promise.all([
    supabase.from("rooms").select("id, number").eq("hotel_id", hotelId).eq("vr_property_id", property.id).order("number"),
    loadOccupancy(supabase, hotelId, addDays(from, -1), to),
    supabase
      .from("vr_owner_entries")
      .select("id, kind, description, amount_cents, tax_rate_percent")
      .eq("hotel_id", hotelId)
      .eq("property_id", property.id)
      .eq("month", month)
      .order("created_at"),
  ]);
  const units = new Map(((roomsRes.data ?? []) as any[]).map((r) => [r.id, r.number as string]));
  const mine = occupancy.filter((o) => units.has(o.roomId));
  const reservationIds = mine.filter((o) => o.source === "reservation").map((o) => o.id.replace(/^res-/, ""));
  let lines: any[] = [];
  if (reservationIds.length) {
    const { data: invoices } = await fetchAllByIds<any>(reservationIds, (ids, from, to) => supabase
      .from("invoices")
      .select("id, reservation_id")
      .eq("hotel_id", hotelId)
      .eq("type", "invoice")
      .eq("status", "issued")
      .in("reservation_id", ids)
      .order("id")
      .range(from, to));
    const byInvoice = new Map(invoices.map((i) => [i.id as string, i.reservation_id]));
    if (byInvoice.size) {
      const { data: items } = await fetchAllByIds<any>([...byInvoice.keys()], (ids, from, to) => supabase
        .from("invoice_items")
        .select("invoice_id, kind, line_gross_cents, tax_rate_percent")
        .eq("hotel_id", hotelId)
        .in("invoice_id", ids)
        .order("id")
        .range(from, to));
      lines = items.map((i) => ({ ...i, reservation_id: byInvoice.get(i.invoice_id) ?? null }));
    }
  }
  const revenue = accommodationByReservation(lines);
  const stays: StatementStay[] = mine.map((o) => {
    const reservationId = o.source === "reservation" ? o.id.replace(/^res-/, "") : null;
    const amount = reservationId ? revenue.get(reservationId) : undefined;
    return {
      id: o.id,
      unit: units.get(o.roomId) ?? "—",
      guest: o.label,
      checkIn: o.start,
      checkOut: o.end,
      source: o.source,
      grossCents: amount ? amount.gross : null,
      netCents: amount ? amount.net : null,
    };
  });
  const entries: OwnerEntry[] = ((entriesRes.error ? [] : entriesRes.data ?? []) as any[])
    .filter((e) => (OWNER_ENTRY_KINDS as readonly string[]).includes(e.kind))
    .map((e) => ({ id: e.id, kind: e.kind, description: e.description, amountCents: e.amount_cents, taxRatePercent: Number(e.tax_rate_percent) }));
  return {
    available: !entriesRes.error,
    entries,
    statement: buildOwnerStatement({
      month,
      units: units.size,
      stays,
      entries,
      commissionPercent: property.commission_percent == null ? null : Number(property.commission_percent),
      cleaningFeeCents: property.cleaning_fee_cents,
    }),
  };
}
