// Shared reservation-command registry — the ONE action list behind Reception
// bar menus, Reservations row menus and the Reservations toolbar.
import test from "node:test";
import assert from "node:assert/strict";
import {
  canExecuteReservationCommand,
  commandsForContext,
  getReservationCommand,
  RESERVATION_COMMANDS,
  roleAllowsCommand,
  TOOLBAR_PINNABLE_COMMAND_IDS,
  type ReservationCommandContext,
  type ReservationCommandReservation,
  type ReservationCommandRuntime,
} from "../lib/front-office/reservation-commands";
import type { HotelMemberRole } from "../lib/auth/permissions";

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
      openStatusDialog: (id, status) => calls.push({ fn: "openStatusDialog", args: [id, status] }),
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

test("destructive commands are confirmed OR open a reason dialog", () => {
  const resolved = commandsForContext(ctx([reservation({ id: "r1" })]));
  const destructive = resolved.filter((r) => r.command.destructive);
  assert.ok(destructive.length >= 2);
  // cancel/no-show intentionally have no window.confirm — they open the reason
  // dialog. Every other destructive command carries an explicit confirmation.
  const dialogCommands = new Set(["cancel", "no-show"]);
  for (const entry of destructive) {
    assert.ok(
      entry.command.confirmation || dialogCommands.has(entry.command.id),
      `${entry.command.id} must confirm or open a dialog`,
    );
  }
});

test("erroneous-record delete is administration-group, last, and detail-only", () => {
  // Hidden on daily surfaces; only the detail surface + server-confirmed
  // pristine flag + owner/manager surfaces it, always last.
  const tableRole = commandsForContext(ctx([reservation({ id: "r1" })]));
  assert.ok(!idsOf(tableRole).includes("delete-erroneous"), "hidden on the reservations table");
  assert.ok(!idsOf(tableRole).includes("delete"), "old broad delete removed entirely");

  const detail = commandsForContext(
    ctx([reservation({ id: "r1", pristineDeletable: true })], "reservation-detail"),
  );
  assert.equal(detail[detail.length - 1].command.id, "delete-erroneous");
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

// ── review follow-up: room-id propagation into command contexts ──────────────
import { toReservationCommandSnapshot } from "../lib/front-office/reservation-commands";

test("toReservationCommandSnapshot carries the REAL room id (calendar → context)", () => {
  // Shape mirrors a Reception calendar reservation (FrontOfficeReservation).
  const assigned = toReservationCommandSnapshot({
    id: "res-1",
    status: "confirmed",
    checkIn: "2036-06-10",
    checkOut: "2036-06-12",
    roomId: "room-uuid-42",
    roomNumber: "204",
    guestName: "Anna Müller",
    email: "anna@x.io",
    phone: "+49 30 1",
    folioLocked: false,
  });
  assert.equal(assigned.roomId, "room-uuid-42");
  const unassigned = toReservationCommandSnapshot({ id: "res-2", status: "confirmed" });
  assert.equal(unassigned.roomId, null);
  // Room number is NEVER a substitute for the id.
  const numberOnly = toReservationCommandSnapshot({ id: "res-3", status: "confirmed", roomNumber: "204" });
  assert.equal(numberOnly.roomId, null);
});

test("Reception context WITH roomId enables Check-in; WITHOUT it shows the assign reason", () => {
  const assigned = ctx(
    [toReservationCommandSnapshot({ id: "r1", status: "confirmed", roomId: "room-1", checkIn: TODAY, checkOut: "2036-06-12" })],
    "reception-calendar",
  );
  const enabled = commandsForContext(assigned).find((r) => r.command.id === "check-in");
  assert.equal(enabled?.enabled, true);
  const bare = ctx(
    [toReservationCommandSnapshot({ id: "r1", status: "confirmed", checkIn: TODAY, checkOut: "2036-06-12" })],
    "reception-calendar",
  );
  const disabled = commandsForContext(bare).find((r) => r.command.id === "check-in");
  assert.equal(disabled?.enabled, false);
  assert.match(disabled?.disabledReason ?? "", /oda atayın/i);
});

test("server-search rows and initial page rows produce EQUIVALENT command eligibility", () => {
  // Same reservation shaped by the initial page mapping vs the server search
  // mapping — the resolved command set must be identical.
  const pageRow = reservation({ id: "same", status: "confirmed", roomId: "room-9" });
  const serverRow = toReservationCommandSnapshot({
    id: "same",
    status: "confirmed",
    checkIn: TODAY,
    checkOut: "2036-06-12",
    roomId: "room-9",
    roomNumber: "109",
    guestName: "Ada Lovelace",
    email: "ada@x.io",
    phone: "+43 1 555",
    balanceCents: 0,
    folioLocked: false,
  });
  const fromPage = commandsForContext(ctx([pageRow]));
  const fromServer = commandsForContext(ctx([serverRow]));
  assert.deepEqual(
    fromServer.map((r) => `${r.command.id}:${r.enabled}`),
    fromPage.map((r) => `${r.command.id}:${r.enabled}`),
  );
});

test("room-cleaning bulk eligibility survives server-search shaping", () => {
  const rows = [
    toReservationCommandSnapshot({ id: "a", status: "checked_in", roomId: "room-1" }),
    toReservationCommandSnapshot({ id: "b", status: "checked_in", roomId: "room-2" }),
  ];
  const resolved = commandsForContext(ctx(rows));
  assert.ok(idsOf(resolved).includes("mark-rooms-clean"), "assigned rooms must enable bulk cleaning");
  const roomless = [
    toReservationCommandSnapshot({ id: "a", status: "checked_in" }),
    toReservationCommandSnapshot({ id: "b", status: "checked_in" }),
  ];
  assert.ok(!idsOf(commandsForContext(ctx(roomless))).includes("mark-rooms-clean"));
});

// ── role-based command visibility (Phase-1 authorization) ────────────────────

function ctxRole(
  reservations: ReservationCommandReservation[],
  role: HotelMemberRole | string,
  surface: ReservationCommandContext["surface"] = "reservations-table",
): ReservationCommandContext {
  return {
    hotelId: HOTEL,
    reservationIds: reservations.map((r) => r.id),
    reservations,
    surface,
    currentUserRole: role,
    today: TODAY,
  };
}

test("housekeeping never sees check-in/out, cancel, delete, invoice or payment", () => {
  const ids = idsOf(commandsForContext(ctxRole([reservation({ id: "r1" })], "housekeeping")));
  for (const forbidden of [
    "check-in", "check-out", "cancel", "no-show", "confirm", "edit",
    "assign-room", "clear-room", "change-room",
    "open-folio", "add-charge", "add-payment", "open-invoices", "create-invoice",
    "lock-folio", "unlock-folio", "delete-erroneous", "move-dates",
  ]) {
    assert.ok(!ids.includes(forbidden), `housekeeping must not see ${forbidden}`);
  }
  // Read-only navigation/copy stays available.
  assert.ok(ids.includes("open"));
  assert.ok(ids.includes("open-guest"));
});

test("accounting sees financial commands but not room operations", () => {
  const resolved = commandsForContext(ctxRole([reservation({ id: "r1" })], "accounting"));
  const ids = idsOf(resolved);
  for (const financial of ["open-folio", "add-charge", "add-payment", "open-invoices", "create-invoice"]) {
    assert.ok(ids.includes(financial), `accounting should see ${financial}`);
  }
  // folio lock is available (unlock only appears when already locked)
  assert.ok(ids.includes("lock-folio"));
  for (const room of ["assign-room", "clear-room", "change-room", "check-in", "check-out"]) {
    assert.ok(!ids.includes(room), `accounting must not see ${room}`);
  }
});

test("front office can check in but cannot unlock a folio or hard-delete", () => {
  const ids = idsOf(commandsForContext(ctxRole([reservation({ id: "r1" })], "front_office")));
  assert.ok(ids.includes("check-in"));
  assert.ok(ids.includes("change-room")); // has a room already → change, not assign
  assert.ok(ids.includes("add-payment"));
  // locked folio → unlock command must be hidden for front office
  const lockedFo = idsOf(
    commandsForContext(ctxRole([reservation({ id: "r1", folioLocked: true })], "front_office")),
  );
  assert.ok(!lockedFo.includes("unlock-folio"), "front office must not unlock");
  assert.ok(!lockedFo.includes("lock-folio"), "folio lock is owner/manager/accounting only");
  // detail surface, pristine reservation → still no hard delete for front office
  const detail = idsOf(
    commandsForContext(
      ctxRole([reservation({ id: "r1", status: "inquiry", pristineDeletable: true })], "front_office", "reservation-detail"),
    ),
  );
  assert.ok(!detail.includes("delete-erroneous"), "hard delete is owner/manager only");
});

test("owner/manager see hard delete only on the detail surface for a pristine reservation", () => {
  for (const role of ["owner", "manager"] as const) {
    const notPristine = idsOf(
      commandsForContext(
        ctxRole([reservation({ id: "r1", status: "inquiry", pristineDeletable: false })], role, "reservation-detail"),
      ),
    );
    assert.ok(!notPristine.includes("delete-erroneous"), `${role}: non-pristine hides delete`);

    const pristine = idsOf(
      commandsForContext(
        ctxRole([reservation({ id: "r1", status: "inquiry", pristineDeletable: true })], role, "reservation-detail"),
      ),
    );
    assert.ok(pristine.includes("delete-erroneous"), `${role}: pristine detail shows delete`);

    // still hidden on the daily table surface even when pristine
    const table = idsOf(
      commandsForContext(
        ctxRole([reservation({ id: "r1", status: "inquiry", pristineDeletable: true })], role, "reservations-table"),
      ),
    );
    assert.ok(!table.includes("delete-erroneous"), `${role}: table never shows hard delete`);
  }
});

test("folio lock and unlock are distinct commands whose label matches the state", () => {
  const unlocked = idsOf(commandsForContext(ctxRole([reservation({ id: "r1", folioLocked: false })], "owner")));
  assert.ok(unlocked.includes("lock-folio"));
  assert.ok(!unlocked.includes("unlock-folio"));
  assert.equal(getReservationCommand("lock-folio")!.label, "Folyoyu kilitle");

  const locked = idsOf(commandsForContext(ctxRole([reservation({ id: "r1", folioLocked: true })], "owner")));
  assert.ok(locked.includes("unlock-folio"));
  assert.ok(!locked.includes("lock-folio"));
  assert.equal(getReservationCommand("unlock-folio")!.label, "Folyo kilidini aç");
  // unlock is the sensitive half — it carries a confirmation
  assert.ok(getReservationCommand("unlock-folio")!.confirmation);
});

test("lock and unlock require DIFFERENT permissions", () => {
  assert.equal(getReservationCommand("lock-folio")!.permission, "folio.lock");
  assert.equal(getReservationCommand("unlock-folio")!.permission, "folio.unlock");
});

test("unknown/empty role sees no sensitive commands (fail-closed surface)", () => {
  for (const role of ["", "admin", "root"]) {
    const ids = idsOf(commandsForContext(ctxRole([reservation({ id: "r1" })], role)));
    for (const sensitive of [
      "check-in", "check-out", "cancel", "no-show", "assign-room",
      "add-charge", "add-payment", "create-invoice", "lock-folio", "delete-erroneous",
    ]) {
      assert.ok(!ids.includes(sensitive), `role '${role}' must not see ${sensitive}`);
    }
    // every returned command must map to a permission the (unknown) role lacks →
    // only permissionless commands could show, and there are none.
    assert.equal(ids.length, 0, `role '${role}' should see nothing`);
  }
});

test("cancel opens the reason dialog instead of mutating status directly", async () => {
  const { runtime, calls } = mockRuntime();
  await getReservationCommand("cancel")!.execute(ctx([reservation({ id: "res-9" })]), runtime);
  assert.deepEqual(calls, [{ fn: "openStatusDialog", args: ["res-9", "cancelled"] }]);
  const noShowRun = mockRuntime();
  await getReservationCommand("no-show")!.execute(ctx([reservation({ id: "res-9" })]), noShowRun.runtime);
  assert.deepEqual(noShowRun.calls, [{ fn: "openStatusDialog", args: ["res-9", "no_show"] }]);
});

test("canExecuteReservationCommand mirrors commandsForContext gating", () => {
  const hkCtx = ctxRole([reservation({ id: "r1" })], "housekeeping");
  assert.equal(canExecuteReservationCommand(getReservationCommand("check-in")!, hkCtx), false);
  const ownerCtx = ctxRole([reservation({ id: "r1" })], "owner");
  assert.equal(canExecuteReservationCommand(getReservationCommand("check-in")!, ownerCtx), true);
  // roleAllowsCommand is the pure permission half
  assert.equal(roleAllowsCommand(getReservationCommand("add-payment")!, "housekeeping"), false);
  assert.equal(roleAllowsCommand(getReservationCommand("add-payment")!, "front_office"), true);
});

test("every command declares a permission (no ungated command)", () => {
  for (const command of RESERVATION_COMMANDS) {
    assert.ok(command.permission, `${command.id} must declare a permission`);
  }
});

test("check-in and no-show stay disabled before the arrival day (mirrors the DB arrival guard)", () => {
  const checkIn = getReservationCommand("check-in")!;
  const noShow = getReservationCommand("no-show")!;
  const future = ctx([reservation({ id: "f", checkIn: "2036-06-11" })]);
  assert.equal(checkIn.isEnabled(future), false);
  assert.match(checkIn.disabledReason!(future) ?? "", /giriş gününde/);
  assert.equal(noShow.isEnabled(future), false);
  assert.match(noShow.disabledReason!(future) ?? "", /giriş gününde/);

  const due = ctx([reservation({ id: "d", checkIn: TODAY })]);
  assert.equal(checkIn.isEnabled(due), true);
  assert.equal(checkIn.disabledReason!(due), null);
  assert.equal(noShow.isEnabled(due), true);

  // A mixed bulk selection stays enabled for the arrivals that are due.
  assert.equal(checkIn.isEnabled(ctx([reservation({ id: "f", checkIn: "2036-06-11" }), reservation({ id: "d" })])), true);
});
