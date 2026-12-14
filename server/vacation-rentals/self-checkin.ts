/* eslint-disable @typescript-eslint/no-explicit-any */
import "server-only";

// Self check-in I/O over the service-role client. Every read and write is
// scoped by the token → (hotel_id, reservation_id) it resolves to; nothing is
// taken from the browser except card ids, which must belong to that
// reservation, and the sanitized sheet values.

import { missingGuestCardFieldsFor } from "@/lib/guest-cards/status";
import { CHECKIN_TOKEN, sanitizeCheckinCard, type CheckinField } from "@/lib/vacation-rentals/self-checkin";

export type CheckinCard = {
  id: string;
  role: string;
  age_at_checkin: number | null;
  completion_status: string;
  legal_first_name: string | null;
  legal_last_name: string | null;
  row: Record<string, any>;
};

export type CheckinContext = {
  linkId: string;
  hotel: { id: string; name: string; timezone: string; country: string | null; contact_email: string | null; contact_phone: string | null; checkin_time: string | null; default_language: string | null; iban: string | null; currency: string | null };
  reservation: { id: string; status: string; check_in: string; check_out: string; adults: number; children: number; guestName: string };
  unitNumber: string | null;
  property: Record<string, any> | null;
  cards: CheckinCard[];
  /** Recorded Kaution (null = none yet, or table not migrated). */
  deposit: { received_cents: number; refunded_cents: number; withheld_cents: number; settled_at: string | null } | null;
};

const AUSTRIAN_COLUMNS = ["document_issue_date", "document_issued_by"];
const isMissingColumn = (error: { code?: string; message?: string } | null | undefined) =>
  !!error && (error.code === "42703" || error.code === "PGRST204" || /does not exist|schema cache|could not find/i.test(error.message ?? ""));

export async function loadCheckinContext(service: any, token: string): Promise<CheckinContext | null> {
  if (!CHECKIN_TOKEN.test(token)) return null;
  const { data: link } = await service.from("vr_checkin_links").select("id, hotel_id, reservation_id").eq("token", token).maybeSingle();
  if (!link) return null;
  const [hotelRes, reservationRes, cardsRes] = await Promise.all([
    service
      .from("hotels")
      .select("id, name, timezone, country, contact_email, contact_phone, checkin_time, default_language, iban, currency")
      .eq("id", link.hotel_id)
      .maybeSingle(),
    service
      .from("reservations")
      .select("id, status, check_in, check_out, adults, children, room_id, guests(first_name, last_name)")
      .eq("hotel_id", link.hotel_id)
      .eq("id", link.reservation_id)
      .maybeSingle(),
    service
      .from("guest_cards")
      .select("*, stay_guests(role, age_at_checkin, occupant_status)", { count: "exact" })
      .eq("hotel_id", link.hotel_id)
      .eq("reservation_id", link.reservation_id)
      .order("created_at"),
  ]);
  const hotel = hotelRes.data;
  const reservation = reservationRes.data;
  if (!hotel || !reservation || hotelRes.error || reservationRes.error || cardsRes.error || cardsRes.count !== (cardsRes.data?.length ?? 0)) return null;
  let unitNumber: string | null = null;
  let property: Record<string, any> | null = null;
  if (reservation.room_id) {
    const { data: room } = await service.from("rooms").select("number, vr_property_id").eq("hotel_id", hotel.id).eq("id", reservation.room_id).maybeSingle();
    unitNumber = room?.number ?? null;
    if (room?.vr_property_id) {
      const { data } = await service.from("vr_properties").select("*").eq("hotel_id", hotel.id).eq("id", room.vr_property_id).maybeSingle();
      property = data ?? null;
    }
  }
  const { data: deposit, error: depositError } = await service
    .from("vr_deposits")
    .select("received_cents, refunded_cents, withheld_cents, settled_at")
    .eq("hotel_id", hotel.id)
    .eq("reservation_id", reservation.id)
    .maybeSingle();
  if (depositError && property?.deposit_before_code) return null;
  const cards: CheckinCard[] = ((cardsRes.data ?? []) as any[])
    .map((c) => {
      const sg = Array.isArray(c.stay_guests) ? c.stay_guests[0] : c.stay_guests;
      return { c, sg };
    })
    .filter(({ c, sg }) => c.completion_status !== "CANCELLED" && sg?.occupant_status !== "REMOVED")
    .map(({ c, sg }) => ({
      id: c.id,
      role: sg?.role ?? "ACCOMPANYING",
      age_at_checkin: sg?.age_at_checkin ?? null,
      completion_status: c.completion_status,
      legal_first_name: c.legal_first_name,
      legal_last_name: c.legal_last_name,
      row: c,
    }));
  return {
    linkId: link.id,
    hotel,
    reservation: {
      id: reservation.id,
      status: reservation.status,
      check_in: reservation.check_in,
      check_out: reservation.check_out,
      adults: reservation.adults ?? 1,
      children: reservation.children ?? 0,
      guestName: [reservation.guests?.first_name, reservation.guests?.last_name].filter(Boolean).join(" "),
    },
    unitNumber,
    property,
    cards,
    deposit: deposit ?? null,
  };
}

export async function markCheckinViewed(service: any, linkId: string) {
  await service.from("vr_checkin_links").update({ last_viewed_at: new Date().toISOString() }).eq("id", linkId);
}

/**
 * Save the guest's sheets. Completed / verified cards are not touched (the
 * front desk corrects those). Returns how many cards are complete afterwards.
 */
export async function saveCheckinCards(
  service: any,
  ctx: CheckinContext,
  submitted: ReadonlyMap<string, Record<string, string>>,
  today: string,
): Promise<{ complete: number; total: number; error?: string }> {
  let complete = 0;
  for (const card of ctx.cards) {
    if (card.completion_status === "COMPLETED" || card.completion_status === "VERIFIED") {
      complete += 1;
      continue;
    }
    const values = sanitizeCheckinCard(card.role, submitted.get(card.id) ?? {}, today);
    const merged: Record<string, any> = { ...card.row, ...values };
    const missing = missingGuestCardFieldsFor(ctx.hotel.country, {
      role: card.role,
      age_at_checkin: card.age_at_checkin,
      legal_first_name: merged.legal_first_name,
      legal_last_name: merged.legal_last_name,
      birth_date: merged.birth_date,
      nationality: merged.nationality,
      document_type: merged.document_type,
      document_number: merged.document_number,
      document_issue_date: merged.document_issue_date,
      document_issued_by: merged.document_issued_by,
      address_line: merged.address_line,
      city: merged.city,
      zip: merged.zip,
      country: merged.country,
      arrival_date: merged.arrival_date,
      departure_date: merged.departure_date,
    });
    const done = missing.length === 0;
    const patch: Record<string, unknown> = {
      ...(values as Partial<Record<CheckinField, string>>),
      privacy_consent: true,
      missing_required_fields: missing,
      completion_status: done ? "COMPLETED" : "DRAFT",
      police_status: done ? "READY" : "NOT_READY",
      completed_at: done ? new Date().toISOString() : null,
    };
    const write = (row: Record<string, unknown>) =>
      service.from("guest_cards").update(row).eq("hotel_id", ctx.hotel.id).eq("reservation_id", ctx.reservation.id).eq("id", card.id).eq("completion_status", card.completion_status).select("id").maybeSingle();
    let { data: saved, error } = await write(patch);
    if (isMissingColumn(error)) {
      const legacy = { ...patch };
      for (const column of AUSTRIAN_COLUMNS) delete legacy[column];
      ({ data: saved, error } = await write(legacy));
    }
    if (error || !saved) return { complete, total: ctx.cards.length, error: "checkin_save_failed" };
    if (done) complete += 1;
  }
  await service.from("vr_checkin_links").update({ submitted_at: new Date().toISOString() }).eq("id", ctx.linkId);
  return { complete, total: ctx.cards.length };
}
