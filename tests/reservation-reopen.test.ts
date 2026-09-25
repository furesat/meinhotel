import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { canOfferReopen, reopenErrorMessage, REOPEN_TARGET } from "../lib/front-office/reservation-reopen";
import { getReservationCommand, type ReservationCommandContext, type ReservationCommandRuntime } from "../lib/front-office/reservation-commands";
import { hasPermission } from "../lib/auth/permissions";
import { reopenPmsReservation } from "../lib/reservations/transactions";

const TODAY = "2026-09-25";
const stay = (status: string, checkIn = "2026-09-24", checkOut = "2026-09-27") => ({ status, checkIn, checkOut });

test("corrections are offered only where they can succeed", () => {
  assert.equal(canOfferReopen("reinstate", stay("cancelled"), TODAY), true);
  assert.equal(canOfferReopen("reinstate", stay("no_show"), TODAY), true);
  assert.equal(canOfferReopen("reinstate", stay("cancelled", "2026-09-20", "2026-09-25"), TODAY), false, "stay already over");
  assert.equal(canOfferReopen("reinstate", stay("confirmed"), TODAY), false);
  assert.equal(canOfferReopen("undo_check_in", stay("checked_in"), TODAY), true);
  assert.equal(canOfferReopen("undo_check_in", stay("confirmed"), TODAY), false);
  assert.equal(canOfferReopen("undo_check_out", stay("checked_out", "2026-09-20", TODAY), TODAY), true);
  assert.equal(canOfferReopen("undo_check_out", stay("checked_out", "2026-09-20", "2026-09-24"), TODAY), false);
  assert.equal(canOfferReopen("undo_check_out", stay("checked_in"), TODAY), false);
  assert.deepEqual(REOPEN_TARGET, { reinstate: "confirmed", undo_check_in: "confirmed", undo_check_out: "checked_in" });
});

test("undo check-out is manager-grade; desk may reinstate and undo check-in", () => {
  assert.equal(hasPermission("front_office", "reservation.reinstate"), true);
  assert.equal(hasPermission("front_office", "reservation.undo_check_in"), true);
  assert.equal(hasPermission("front_office", "reservation.undo_check_out"), false);
  assert.equal(hasPermission("manager", "reservation.undo_check_out"), true);
  assert.equal(hasPermission("housekeeping", "reservation.reinstate"), false);
  assert.equal(hasPermission("accounting", "reservation.undo_check_in"), false);
});

test("commands open the shared reason dialog with the right correction", () => {
  const opened: string[] = [];
  const runtime = { openStatusDialog: (_id: string, target: string) => opened.push(target) } as unknown as ReservationCommandRuntime;
  const ctx = (status: string): ReservationCommandContext => ({
    hotelId: "h",
    reservationIds: ["r"],
    reservations: [{ id: "r", status, checkIn: "2026-09-24", checkOut: "2026-09-27", roomId: "room" }],
    surface: "reservations-table",
    currentUserRole: "owner",
    today: TODAY,
  });
  for (const [id, status, target] of [
    ["reinstate", "cancelled", "reinstate"],
    ["undo-check-in", "checked_in", "undo_check_in"],
    ["undo-check-out", "checked_out", "undo_check_out"],
  ] as const) {
    const command = getReservationCommand(id)!;
    assert.ok(command, id);
    assert.equal(command.isVisible(ctx(status)), true, id);
    assert.equal(command.isVisible(ctx("confirmed")), false, `${id} hidden for confirmed`);
    command.execute(ctx(status), runtime);
    assert.equal(opened.at(-1), target);
  }
});

test("typed failures become Turkish desk messages", () => {
  assert.match(reopenErrorMessage("invalid_transition", "undo_check_out_invoiced"), /fatura/);
  assert.match(reopenErrorMessage("invalid_transition", "undo_check_in_posted"), /ücret/);
  assert.match(reopenErrorMessage("room_unavailable"), /dolu/);
  assert.match(reopenErrorMessage("reopen_reason_required"), /neden/);
  assert.match(reopenErrorMessage("migration_unavailable"), /20260925120000/);
  assert.match(reopenErrorMessage("invalid_transition", "unknown"), /tamamlanamadı/);
});

test("the wrapper is one RPC call carrying the operator's reason", async () => {
  const calls: { name: string; args: Record<string, unknown> }[] = [];
  const db = {
    rpc: async (name: string, args: Record<string, unknown>) => {
      calls.push({ name, args });
      return { data: { reservation_id: "r", status: "confirmed", room_released: true }, error: null };
    },
  };
  const out = await reopenPmsReservation(db, { hotelId: "h", reservationId: "r", action: "reinstate", reason: "yanlış iptal" });
  assert.deepEqual(out, { ok: true, data: { reservationId: "r", status: "confirmed", roomReleased: true } });
  assert.deepEqual(calls, [
    { name: "reopen_pms_reservation", args: { p_hotel_id: "h", p_reservation_id: "r", p_action: "reinstate", p_reason: "yanlış iptal" } },
  ]);

  const failing = { rpc: async () => ({ data: null, error: { code: "PT409", message: "pms_invalid_transition", details: "undo_check_in_day" } }) };
  assert.deepEqual(await reopenPmsReservation(failing, { hotelId: "h", reservationId: "r", action: "undo_check_in", reason: "x" }), {
    ok: false,
    code: "invalid_transition",
    detail: "undo_check_in_day",
  });
});

test("migration guards every correction in the database", () => {
  const sql = readFileSync("supabase/migrations/20260925120000_reservation_reopen.sql", "utf8");
  for (const detail of ["reinstate_past", "undo_check_in_day", "undo_check_in_posted", "undo_check_out_day", "undo_check_out_locked", "undo_check_out_invoiced"]) {
    assert.match(sql, new RegExp(`detail = '${detail}'`), detail);
  }
  assert.match(sql, /p_action = 'undo_check_out'[\s\S]*array\['owner', 'manager'\]/);
  assert.match(sql, /insert into public\.reservation_lifecycle_events/);
  assert.match(sql, /pms_room_has_conflict/);
  assert.doesNotMatch(sql, /create or replace function public\.transition_pms_reservation/);
});
