/* eslint-disable @typescript-eslint/no-explicit-any */
// Authoritative, server-side, hotel-scoped room availability. The browser never
// loads all reservations and computes hotel inventory itself — it calls the
// action (server/actions/room-availability.ts), which calls THIS service, which
// loads the canonical occupancy from the database and feeds the pure policy
// module (lib/front-office/room-availability.ts).
//
// Sources reconciled (verified against the schema):
//   - room_stays (authoritative): status ∈ reserved/in_house block; the DB
//     exclusion constraint keys on exactly these.
//   - reservations (compat): confirmed/checked_in rows with a room_id, for
//     transitional records not yet represented as a room_stay. Deduped against
//     room_stays by owning reservation in the pure module.
//   - room_blocks: active out-of-order/out-of-service periods → maintenance_block;
//   - rooms.is_active + housekeeping_status; room_categories capacity fields;
//     the hotel require_inspection_before_sellable setting.

import { getCurrentMembership, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import {
  buildAvailableRoomOptions,
  type AvailableRoomOption,
  type RoomInput,
  type StayBlock,
} from "@/lib/front-office/room-availability";
import { blockedRoomIds, type RoomBlock } from "@/lib/housekeeping/room-blocks";

export type AvailabilityInput = {
  from: string;
  to: string;
  adults?: number | null;
  children?: number | null;
  roomTypeId?: string | null;
  excludeReservationId?: string | null;
};

export type AvailabilityResult =
  | { ok: true; options: AvailableRoomOption[] }
  | { ok: false; code: "no_hotel" | "error" };

function readRequireInspection(settings: unknown): boolean {
  if (settings && typeof settings === "object" && !Array.isArray(settings)) {
    return (settings as Record<string, unknown>).require_inspection_before_sellable === true;
  }
  return false;
}

/**
 * Load selectable-aware room options for the current hotel and the requested
 * stay. Occupancy is queried for the [from,to) window only. Never throws to the
 * caller — returns a safe typed result.
 */
export async function loadHotelAvailability(input: AvailabilityInput): Promise<AvailabilityResult> {
  try {
    await requireUser();
    const membership = await getCurrentMembership();
    if (!membership) return { ok: false, code: "no_hotel" };
    const hotelId = membership.hotel.id;
    const requireInspection = readRequireInspection((membership.hotel as { settings?: unknown }).settings);

    const supabase = await createClient();

    // Rooms + real capacity model. Untyped select (is_active + capacity columns
    // are newer than the generated types).
    const { data: roomRows, error: roomError, count: roomCount } = await (supabase.from("rooms" as never) as any)
      .select(
        "id, number, floor, housekeeping_status, is_active, category_id, room_categories(code, name, min_occupancy, max_occupancy, max_adults, max_children)",
        { count: "exact" },
      )
      .eq("hotel_id", hotelId)
      .order("number");
    if (roomError || roomCount !== (roomRows?.length ?? 0)) {
      console.error("pms:availability-rooms-failed", { code: roomError?.code ?? "incomplete_rows" });
      return { ok: false, code: "error" };
    }
    const rooms = (roomRows ?? []) as RoomInput[];

    // Date-ranged maintenance and channel blocks. An incomplete read is not availability.
    const { data: blockRows, error: blockError, count: blockCount } = await (supabase.from("room_blocks" as never) as any)
      .select("id, room_id, start_date, end_date, kind, reason, released_at", { count: "exact" })
      .eq("hotel_id", hotelId)
      .is("released_at", null)
      .lt("start_date", input.to)
      .gt("end_date", input.from);
    if (blockError || blockCount !== (blockRows?.length ?? 0)) return { ok: false, code: "error" };
    const blocked = blockedRoomIds((blockRows ?? []) as RoomBlock[], input.from, input.to);
    for (const room of rooms) if (blocked.has(room.id)) room.maintenance_blocked = true;

    const blocks: StayBlock[] = [];

    // Authoritative occupancy: room_stays in the window with a blocking status.
    const { data: stayRows, error: stayError, count: stayCount } = await (supabase.from("room_stays" as never) as any)
      .select("reservation_id, room_id, status, check_in, check_out", { count: "exact" })
      .eq("hotel_id", hotelId)
      .in("status", ["reserved", "in_house"])
      .lt("check_in", input.to)
      .gt("check_out", input.from);
    if (stayError || stayCount !== (stayRows?.length ?? 0)) return { ok: false, code: "error" };
    for (const row of (stayRows ?? []) as any[]) {
      blocks.push({
        reservation_id: row.reservation_id ?? null,
        room_id: row.room_id ?? null,
        status: row.status,
        source: "room_stay",
        check_in: row.check_in,
        check_out: row.check_out,
      });
    }

    // Compatibility: confirmed/checked_in reservations with a room_id in the
    // window (deduped against room_stays by owning reservation in the policy).
    const { data: resRows, error: resError, count: resCount } = await (supabase.from("reservations" as never) as any)
      .select("id, room_id, status, check_in, check_out", { count: "exact" })
      .eq("hotel_id", hotelId)
      .in("status", ["confirmed", "checked_in"])
      .not("room_id", "is", null)
      .lt("check_in", input.to)
      .gt("check_out", input.from);
    if (resError || resCount !== (resRows?.length ?? 0)) return { ok: false, code: "error" };
    for (const row of (resRows ?? []) as any[]) {
      blocks.push({
        reservation_id: row.id ?? null,
        room_id: row.room_id ?? null,
        status: row.status,
        source: "reservation",
        check_in: row.check_in,
        check_out: row.check_out,
      });
    }

    const options = buildAvailableRoomOptions(rooms, blocks, {
      from: input.from,
      to: input.to,
      adults: input.adults ?? null,
      children: input.children ?? null,
      roomTypeId: input.roomTypeId ?? null,
      excludeReservationId: input.excludeReservationId ?? null,
      requireInspection,
    });
    return { ok: true, options };
  } catch (error) {
    console.error("pms:availability-crashed", error);
    return { ok: false, code: "error" };
  }
}
