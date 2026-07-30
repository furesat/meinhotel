/* eslint-disable @typescript-eslint/no-explicit-any */
"use server";

// Load the occupants of an EXISTING reservation for the edit flow. The
// authoritative source is reservation_occupants (role/kind/ordinal/slot_key +
// stay nationality/DOB/age + primary stay phone/email). For older reservations
// with no occupant-context rows we fall back to reservations.adults/children +
// reservation_guests, mapping each linked guest onto the derived accompanying
// slot skeleton in order — WITHOUT inventing a child age (a guest that lands in a
// child slot keeps a null age). Everything is hotel-scoped via the RLS client.

import { revalidatePath } from "next/cache";
import { getCurrentHotel, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import {
  reconstructOccupantSlots,
  type OccupantContextRow,
} from "@/lib/front-office/occupant-reload";
import { collectOccupantsFromPayload } from "@/lib/front-office/collect-occupants";
import { occupantErrorMessage } from "@/lib/front-office/occupant-errors";
import { updatePmsReservationWithOccupants, pmsErrorMessage } from "@/lib/reservations/transactions";

export type LoadedOccupantGuest = {
  id: string;
  hotel_id: string;
  first_name: string | null;
  last_name: string | null;
  company_name: string | null;
  email: string | null;
  phone: string | null;
  city: string | null;
  nationality: string | null;
  date_of_birth: string | null;
};

export type LoadedOccupant = {
  slotKey: string;
  role: "primary" | "accompanying";
  kind: "adult" | "child";
  ordinal: number;
  humanIndex: number;
  guest: LoadedOccupantGuest | null;
  /** Stay context (may differ from the guest profile). */
  nationality: string | null;
  dateOfBirth: string | null;
  ageAtCheckin: number | null;
  phone: string | null;
  email: string | null;
};

export type LoadReservationOccupantsResult =
  | { ok: true; adults: number; children: number; updatedAt: string | null; occupants: LoadedOccupant[] }
  | { ok: false; error: string };

const GUEST_COLS =
  "id, hotel_id, first_name, last_name, company_name, email, phone, city, nationality, date_of_birth";

export async function loadReservationOccupants(reservationId: string): Promise<LoadReservationOccupantsResult> {
  try {
    const user = await requireUser();
    const hotel = await getCurrentHotel(user.id);
    if (!hotel) return { ok: false, error: "Önce bir otel oluşturun." };
    const id = (reservationId ?? "").trim();
    if (!id) return { ok: false, error: "Rezervasyon bulunamadı." };
    const supabase = await createClient();

    const { data: reservation } = await (supabase.from("reservations" as never) as any)
      .select("id, hotel_id, adults, children, primary_guest_id, updated_at")
      .eq("id", id)
      .maybeSingle();
    if (!reservation || reservation.hotel_id !== hotel.id) {
      return { ok: false, error: "Rezervasyon bulunamadı." };
    }
    const adults = Number(reservation.adults) || 1;
    const children = Number(reservation.children) || 0;

    const { data: occRows } = await (supabase.from("reservation_occupants" as never) as any)
      .select("guest_id, role, kind, ordinal, slot_key, age_at_checkin, nationality, date_of_birth, phone, email")
      .eq("reservation_id", id);

    let rows: OccupantContextRow[] = (occRows ?? []) as OccupantContextRow[];

    // Legacy fallback: no occupant-context rows → synthesize from the primary +
    // reservation_guests, mapping guests onto the accompanying slot skeleton in
    // order. Child ages are NEVER invented.
    if (rows.length === 0) {
      const { data: links } = await (supabase.from("reservation_guests" as never) as any)
        .select("guest_id, id")
        .eq("reservation_id", id)
        .order("id", { ascending: true });
      const accompanying = (links ?? []).map((l: { guest_id: string }) => l.guest_id);
      const synthetic: OccupantContextRow[] = [
        { guest_id: reservation.primary_guest_id, role: "primary", kind: "adult", ordinal: 0, slot_key: "adult-0", age_at_checkin: null, nationality: null, date_of_birth: null },
      ];
      const accSlots: { kind: "adult" | "child"; ordinal: number; slot_key: string }[] = [];
      for (let i = 1; i <= Math.max(0, adults - 1); i += 1) accSlots.push({ kind: "adult", ordinal: i, slot_key: `adult-${i}` });
      for (let i = 0; i < children; i += 1) accSlots.push({ kind: "child", ordinal: i, slot_key: `child-${i}` });
      accompanying.forEach((guestId: string, index: number) => {
        const slot = accSlots[index];
        if (!slot) return; // more links than declared slots → leave for manual review
        synthetic.push({ guest_id: guestId, role: "accompanying", kind: slot.kind, ordinal: slot.ordinal, slot_key: slot.slot_key, age_at_checkin: null, nationality: null, date_of_birth: null });
      });
      rows = synthetic;
    }

    const slots = reconstructOccupantSlots(rows, adults, children);

    // Batch-load the guest profiles for the assigned slots (hotel-scoped).
    const guestIds = Array.from(new Set(slots.map((s) => s.guestId).filter((g): g is string => Boolean(g))));
    const guestById = new Map<string, LoadedOccupantGuest>();
    if (guestIds.length) {
      const { data: guests } = await (supabase.from("guests" as never) as any)
        .select(GUEST_COLS)
        .eq("hotel_id", hotel.id)
        .in("id", guestIds);
      for (const g of (guests ?? []) as LoadedOccupantGuest[]) guestById.set(g.id, g);
    }

    const occupants: LoadedOccupant[] = slots.map((slot) => ({
      slotKey: slot.slotKey,
      role: slot.role,
      kind: slot.kind,
      ordinal: slot.ordinal,
      humanIndex: slot.humanIndex,
      guest: slot.guestId ? guestById.get(slot.guestId) ?? null : null,
      nationality: slot.nationality,
      dateOfBirth: slot.dateOfBirth,
      ageAtCheckin: slot.ageAtCheckin,
      phone: slot.phone,
      email: slot.email,
    }));

    return { ok: true, adults, children, updatedAt: reservation.updated_at ?? null, occupants };
  } catch (error) {
    console.error("pms:load-reservation-occupants-crashed", error);
    return { ok: false, error: "Misafirler yüklenemedi. Tekrar deneyin." };
  }
}

// ── Edit: update an existing reservation's occupants atomically ───────────────

type UpdateOccupantsState = { ok: boolean; error?: string; code?: string };

function s(formData: FormData, key: string): string {
  const v = formData.get(key);
  return typeof v === "string" ? v.trim() : "";
}

/**
 * Update an existing reservation's occupants (and dates / room / counts / primary)
 * in ONE atomic transaction via update_pms_reservation_occupants. Classification
 * refs the occupant panel does not edit (board/rate/agency/market/segment/source/
 * rate_plan/notes) are read from the current reservation and preserved. A failure
 * leaves the original reservation unchanged; typed outcomes map to safe messages.
 */
export async function updateReservationOccupants(
  _prev: UpdateOccupantsState,
  formData: FormData,
): Promise<UpdateOccupantsState> {
  try {
    const user = await requireUser();
    const hotel = await getCurrentHotel(user.id);
    if (!hotel) return { ok: false, error: "Önce bir otel oluşturun." };
    const id = s(formData, "id");
    if (!id) return { ok: false, error: "Rezervasyon bulunamadı." };
    const supabase = await createClient();

    // Ownership check only — the RPC preserves every non-occupant field directly
    // from the locked reservation row (no stale values pass through this action).
    const { data: existing } = await (supabase.from("reservations" as never) as any)
      .select("id, hotel_id")
      .eq("id", id)
      .maybeSingle();
    if (!existing || existing.hotel_id !== hotel.id) return { ok: false, error: "Rezervasyon bulunamadı." };

    const primaryGuestId = s(formData, "primary_guest_id") || null;
    if (!primaryGuestId) return { ok: false, error: "Birincil misafir gerekli." };
    const checkIn = s(formData, "check_in");
    const checkOut = s(formData, "check_out");
    if (!checkIn || !checkOut || checkOut <= checkIn) return { ok: false, error: "Giriş/çıkış tarihleri geçersiz." };
    const adults = Math.max(1, Number.parseInt(s(formData, "adults") || "1", 10) || 1);
    const children = Math.max(0, Number.parseInt(s(formData, "children") || "0", 10) || 0);
    const roomId = s(formData, "room_id") || null;

    const collected = await collectOccupantsFromPayload(
      supabase, hotel.id, s(formData, "occupants"), adults, children, primaryGuestId, "tr",
    );
    if (!collected.ok) return { ok: false, error: collected.error };

    // Primary STAY context (never overwrites the existing profile).
    const primaryNationality = s(formData, "primary_nationality") || null;
    const primaryPhone = s(formData, "primary_phone") || null;
    const primaryEmail = s(formData, "primary_email") || null;
    const stay = {
      ...(primaryNationality ? { nationality: primaryNationality } : {}),
      ...(primaryPhone ? { stay_phone: primaryPhone } : {}),
      ...(primaryEmail ? { stay_email: primaryEmail } : {}),
    };

    // The occupant panel does not edit notes/refs — the RPC preserves them from
    // the locked row, so pass null (never a stale value from this action).
    const outcome = await updatePmsReservationWithOccupants(supabase, {
      hotelId: hotel.id,
      reservationId: id,
      roomId,
      checkIn,
      checkOut,
      adults,
      children,
      notes: null,
      reservationType: "overnight",
      boardTypeId: null,
      rateTypeId: null,
      agencyId: null,
      marketId: null,
      segmentId: null,
      sourceId: null,
      ratePlanId: null,
      primaryGuestId,
      guest: Object.keys(stay).length ? stay : null,
      additionalGuests: collected.guests,
      expectedUpdatedAt: s(formData, "expected_updated_at") || null,
    });
    if (!outcome.ok) {
      const message =
        outcome.code === "room_unavailable"
          ? occupantErrorMessage("room_became_unavailable", "tr")
          : outcome.code === "occupant_locked"
            ? occupantErrorMessage("occupant_locked", "tr")
            : outcome.code === "reservation_update_conflict"
              ? occupantErrorMessage("reservation_update_conflict", "tr")
              : pmsErrorMessage(outcome.code, outcome.detail);
      return { ok: false, code: outcome.code, error: message };
    }

    revalidatePath("/reception");
    revalidatePath("/reservations");
    revalidatePath("/room-rack");
    return { ok: true };
  } catch (error) {
    console.error("pms:update-reservation-occupants-crashed", error);
    return { ok: false, code: "error", error: "Rezervasyon güncellenemedi. Tekrar deneyin." };
  }
}
