// Shared reservation-command registry — the ONE action list behind Reception
// bar menus, Reservations row menus and the Reservations toolbar.
import test from "node:test";
import assert from "node:assert/strict";
import {
  commandsForContext,
  getReservationCommand,
  RESERVATION_COMMANDS,
  TOOLBAR_PINNABLE_COMMAND_IDS,
  type ReservationCommandContext,
  type ReservationCommandReservation,
  type ReservationCommandRuntime,
} from "../lib/front-office/reservation-commands";

const HOTEL = "aaaaaaaa-0000-0000-0000-00000000000a";
const TODAY = "2036-06-10";

function reservation(partial: Partial<ReservationCommandReservation> & { id: string }): ReservationCommandReservation {
  return {
    status: "confirmed",
    checkIn: TODAY,
    checkOut: "2036-06-12",
    roomId: "room-1",
    roomNumber: "101",
    guestName: "Ada Lovelace",
    email: "ada@x.io",
    phone: "+43 1 555",
    balanceCents: 0,
    folioLocked: false,
    ...partial,
  };
}

function ctx(
  reservations: ReservationCommandReservation[],
  surface: ReservationCommandContext["surface"] = "reservations-table",
): ReservationCommandContext {
  return {
    hotelId: HOTEL,
    reservationIds: reservations.map((r) => r.id),
    reservations,
    surface,
    currentUserRole: "owner",
    today: TODAY,
  };
}

type Call = { fn: string; args: unknown[] };
function mockRuntime(): { runtime: ReservationCommandRuntime; calls: Call[] } {
  const calls: Call[] = [];
  const ok = { ok: true as const };
  const record =
    (fn: string, result: unknown = ok) =>
    (...args: unknown[]) => {
      calls.push({ fn, args });
      return Promise.resolve(result) as never;
    };
  return {
    calls,
    runtime: {
      navigate: (url) => calls.push({ fn: "navigate", args: [url] }),
      openInNewTab: (url) => calls.push({ fn: "openInNewTab", args: [url] }),
      copyText: record("copyText"),
      changeStatus: record("changeStatus"),
      bulkCheckIn: record("bulkCheckIn", { ok: true, count: 2, skipped: 1 }),
      bulkMarkRoomsClean: record("bulkMarkRoomsClean", { ok: true, count: 2 }),
      assignRoomAuto: record("assignRoomAuto"),
      clearRoom: record("clearRoom"),
      setFolioLocked: record("setFolioLocked"),
      createInvoice: record("createInvoice"),
      deleteReservation: record("deleteReservation"),
      exportCsv: (ids) => calls.push({ fn: "exportCsv", args: [ids] }),
    },
  };
}

const idsOf = (c: ReturnType<typeof commandsForContext>) => c.map((r) => r.command.id);

test("both surfaces resolve from the SAME registry with identical availability", () => {
  const row = reservation({ id: "r1" });
  const table = commandsForContext(ctx([row], "reservations-table"));
  const calendar = commandsForContext(ctx([row], "reception-calendar"));
  const surfaceOnly = new Set(["export-csv", "open-in-reception", "open-in-reservations"]);
  assert.deepEqual(
    idsOf(table).filter((id) => !surfaceOnly.has(id)),
    idsOf(calendar).filter((id) => !surfaceOnly.has(id)),
  );
});

test("confirmed reservation with room: check-in visible+enabled, check-out absent", () => {
  const resolved = commandsForContext(ctx([reservation({ id: "r1" })]));
  const ids = idsOf(resolved);
  assert.ok(ids.includes("check-in"));
  assert.ok(!ids.includes("check-out"));
  assert.ok(ids.includes("cancel"));
  assert.ok(ids.includes("no-show"));
  const checkIn = resolved.find((r) => r.command.id === "check-in");
  assert.equal(checkIn?.enabled, true);
});

test("checked-in reservation: check-out visible, check-in/cancel/no-show absent", () => {
  const ids = idsOf(commandsForContext(ctx([reservation({ id: "r1", status: "checked_in" })])));
  assert.ok(ids.includes("check-out"));
  assert.ok(!ids.includes("check-in"));
  assert.ok(!ids.includes("cancel"));
  assert.ok(!ids.includes("no-show"));
  assert.ok(ids.includes("add-charge"));
});

test("checked-out/cancelled reservations: stay transitions are restricted", () => {
  for (const status of ["checked_out", "cancelled", "no_show"]) {
    const ids = idsOf(commandsForContext(ctx([reservation({ id: "r1", status })])));
    for (const forbidden of ["check-in", "check-out", "cancel", "no-show", "confirm", "add-charge", "move-dates"]) {
      assert.ok(!ids.includes(forbidden), `${forbidden} must be absent for ${status}`);
    }
    assert.ok(ids.includes("open")); // history stays reachable
  }
});

test("confirmed without room: check-in disabled WITH a reason", () => {
  const resolved = commandsForContext(ctx([reservation({ id: "r1", roomId: null })]));
  const checkIn = resolved.find((r) => r.command.id === "check-in");
  assert.equal(checkIn?.enabled, false);
  assert.match(checkIn?.disabledReason ?? "", /oda atayın/i);
  assert.ok(idsOf(resolved).includes("assign-room"));
  assert.ok(!idsOf(resolved).includes("clear-room"));
});

test("locked folio disables add-charge with a reason", () => {
  const resolved = commandsForContext(ctx([reservation({ id: "r1", folioLocked: true })]));
  const charge = resolved.find((r) => r.command.id === "add-charge");
  assert.equal(charge?.enabled, false);
  assert.match(charge?.disabledReason ?? "", /kilitli/i);
});

test("multi-selection keeps only multi-capable commands", () => {
  const rows = [reservation({ id: "r1" }), reservation({ id: "r2" })];
  const resolved = commandsForContext(ctx(rows));
  for (const entry of resolved) assert.equal(entry.command.supportsMultiple, true);
  const ids = idsOf(resolved);
  assert.ok(ids.includes("check-in"));
  assert.ok(ids.includes("mark-rooms-clean"));
  assert.ok(ids.includes("export-csv"));
  assert.ok(!ids.includes("open"));
  assert.ok(!ids.includes("delete"));
});

test("execution receives EXPLICIT ids — single check-in targets the context id", async () => {
  const { runtime, calls } = mockRuntime();
  const row = reservation({ id: "res-42" });
  await getReservationCommand("check-in")!.execute(ctx([row]), runtime);
  assert.deepEqual(calls, [{ fn: "changeStatus", args: ["res-42", "checked_in"] }]);
});

test("bulk check-in passes only the ELIGIBLE explicit ids, never component state", async () => {
  const { runtime, calls } = mockRuntime();
  const rows = [
    reservation({ id: "a" }),
    reservation({ id: "b", roomId: null }), // ineligible: no room
    reservation({ id: "c", status: "checked_in" }), // ineligible: wrong status
    reservation({ id: "d" }),
  ];
  const result = await getReservationCommand("check-in")!.execute(ctx(rows), runtime);
  assert.deepEqual(calls, [{ fn: "bulkCheckIn", args: [["a", "d"]] }]);
  assert.equal(result.ok, true);
  assert.match(result.ok ? result.message ?? "" : "", /2 check-in/);
});

test("copy commands only appear when the data exists (no fake actions)", () => {
  const withNothing = reservation({ id: "r1", email: null, phone: null, guestName: undefined });
  const ids = idsOf(commandsForContext(ctx([withNothing])));
  assert.ok(!ids.includes("copy-phone"));
  assert.ok(!ids.includes("copy-email"));
  assert.ok(!ids.includes("copy-guest-name"));
  assert.ok(ids.includes("copy-ref"));
});

test("destructive commands carry confirmations and are grouped last", () => {
  const resolved = commandsForContext(ctx([reservation({ id: "r1" })]));
  const destructive = resolved.filter((r) => r.command.destructive);
  assert.ok(destructive.length >= 2);
  for (const entry of destructive) assert.ok(entry.command.confirmation, `${entry.command.id} needs confirmation`);
  assert.equal(resolved[resolved.length - 1].command.id, "delete");
});

test("no placeholder commands exist (every command executes something real)", () => {
  for (const command of RESERVATION_COMMANDS) {
    assert.equal(typeof command.execute, "function");
    assert.ok(command.label.trim().length > 0);
  }
  // Explicitly: no messaging/duplicate placeholders in the registry.
  assert.equal(getReservationCommand("send-message"), undefined);
  assert.equal(getReservationCommand("duplicate"), undefined);
});

test("toolbar pinnable ids are real commands and delete is not pinnable", () => {
  for (const id of TOOLBAR_PINNABLE_COMMAND_IDS) {
    assert.ok(getReservationCommand(id), `${id} must exist`);
  }
  assert.ok(!(TOOLBAR_PINNABLE_COMMAND_IDS as readonly string[]).includes("delete"));
  assert.ok(!(TOOLBAR_PINNABLE_COMMAND_IDS as readonly string[]).includes("cancel"));
});

test("surface-specific commands: reception offers 'open in reservations', table offers reception jump + csv", () => {
  const row = reservation({ id: "r1" });
  const reception = idsOf(commandsForContext(ctx([row], "reception-calendar")));
  const table = idsOf(commandsForContext(ctx([row], "reservations-table")));
  assert.ok(reception.includes("open-in-reservations"));
  assert.ok(!reception.includes("open-in-reception"));
  assert.ok(!reception.includes("export-csv"));
  assert.ok(table.includes("open-in-reception"));
  assert.ok(table.includes("export-csv"));
});

test("empty selection resolves no commands", () => {
  assert.deepEqual(commandsForContext(ctx([])), []);
});
