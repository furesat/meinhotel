// Complete server-search engine: the SERVER path applies every active
// criterion (NL + status/room/guest + advanced AST) before truncation, counts
// matches beyond the display slice and only claims an exact total when every
// candidate page was evaluated.
import test from "node:test";
import assert from "node:assert/strict";
import {
  buildSearchPredicate,
  runPagedReservationSearch,
  validateServerSearchInput,
  type ReservationServerSearchInput,
} from "../lib/front-office/reservation-search-core";
import type { FilterableReservationRow } from "../lib/front-office/reservation-filters";

const TODAY = "2036-06-10";

function row(partial: Partial<FilterableReservationRow> & { id: string }): FilterableReservationRow {
  return {
    status: "confirmed",
    checkIn: "2036-06-10",
    checkOut: "2036-06-12",
    nights: 2,
    roomId: "room-1",
    roomNumber: "101",
    roomType: "STD",
    floor: 1,
    hkStatus: "clean",
    guest: "Ada Lovelace",
    vip: false,
    blacklist: false,
    hasNote: false,
    adults: 2,
    children: 0,
    balanceCents: 0,
    channel: "Direkt",
    email: "ada@x.io",
    phone: "+43 1 555",
    createdAt: "2036-06-01T10:00:00Z",
    nationality: "AT",
    folioLocked: false,
    ...partial,
  };
}

function input(partial: Partial<ReservationServerSearchInput> = {}): ReservationServerSearchInput {
  return { filter: null, searchText: "", status: null, room: "", guest: "", ...partial };
}

// ── input validation ─────────────────────────────────────────────────────────

test("validateServerSearchInput enforces lengths, status whitelist and AST validity", () => {
  assert.ok(validateServerSearchInput(input()).ok);
  assert.ok(!validateServerSearchInput(input({ searchText: "x".repeat(201) })).ok);
  assert.ok(!validateServerSearchInput(input({ room: "9".repeat(201) })).ok);
  assert.ok(!validateServerSearchInput(input({ status: "evil_status" })).ok);
  assert.ok(validateServerSearchInput(input({ status: "confirmed" })).ok);
  const badFilter = { id: "g", combinator: "and" as const, conditions: [{ id: "c", field: "evil", operator: "eq" as const, value: 1 }] };
  assert.ok(!validateServerSearchInput(input({ filter: badFilter })).ok);
});

// ── combined predicate (identical semantics to the client) ───────────────────

test("guest filter is applied server-side", () => {
  const match = buildSearchPredicate(input({ guest: "müller" }), TODAY);
  assert.ok(match(row({ id: "1", guest: "Anna Müller" })));
  assert.ok(!match(row({ id: "2", guest: "Ada Lovelace" })));
});

test("room filter is applied server-side", () => {
  const match = buildSearchPredicate(input({ room: "204" }), TODAY);
  assert.ok(match(row({ id: "1", roomNumber: "204" })));
  assert.ok(!match(row({ id: "2", roomNumber: "101" })));
  assert.ok(!match(row({ id: "3", roomNumber: null })));
});

test("status filter is applied server-side", () => {
  const match = buildSearchPredicate(input({ status: "checked_in" }), TODAY);
  assert.ok(match(row({ id: "1", status: "checked_in" })));
  assert.ok(!match(row({ id: "2", status: "confirmed" })));
});

test("natural-language query resolves identically on the server ('bugün giriş yapan VIP')", () => {
  const match = buildSearchPredicate(input({ searchText: "bugün giriş yapan VIP" }), TODAY);
  assert.ok(match(row({ id: "1", checkIn: TODAY, vip: true })));
  assert.ok(!match(row({ id: "2", checkIn: TODAY, vip: false })));
  assert.ok(!match(row({ id: "3", checkIn: "2036-06-11", vip: true })));
});

test("free text matches guest/room/id/email/phone/status/room type/channel", () => {
  const byEmail = buildSearchPredicate(input({ searchText: "ada@x.io" }), TODAY);
  assert.ok(byEmail(row({ id: "1" })));
  const byChannel = buildSearchPredicate(input({ searchText: "booking" }), TODAY);
  assert.ok(byChannel(row({ id: "2", channel: "Acente · Booking" })));
  assert.ok(!byChannel(row({ id: "3", channel: "Direkt" })));
});

test("advanced filter combines with basic criteria using AND", () => {
  const filter = {
    id: "g",
    combinator: "and" as const,
    conditions: [{ id: "c", field: "balance", operator: "gt" as const, value: 0 }],
  };
  const match = buildSearchPredicate(input({ filter, guest: "ada", status: "confirmed" }), TODAY);
  assert.ok(match(row({ id: "1", balanceCents: 500 })));
  assert.ok(!match(row({ id: "2", balanceCents: 0 }))); // AST fails
  assert.ok(!match(row({ id: "3", balanceCents: 500, guest: "Grace" }))); // guest fails
  assert.ok(!match(row({ id: "4", balanceCents: 500, status: "cancelled" }))); // status fails
});

// ── bounded page-walk ────────────────────────────────────────────────────────

function pager(all: FilterableReservationRow[]) {
  return async (offset: number, limit: number) => all.slice(offset, offset + limit);
}

test("a matching row beyond the display slice is still counted (and hasMore set)", async () => {
  // 30 candidates, every third matches; display slice of 5.
  const all = Array.from({ length: 30 }, (_, i) =>
    row({ id: `r${i}`, guest: i % 3 === 0 ? "Target Guest" : "Other" }),
  );
  const outcome = await runPagedReservationSearch({
    fetchPage: pager(all),
    predicate: (r) => r.guest === "Target Guest",
    pageSize: 10,
    maxPages: 10,
    resultLimit: 5,
  });
  assert.equal(outcome.total, 10, "matches across ALL pages must be counted");
  assert.equal(outcome.rows.length, 5, "display slice respected");
  assert.equal(outcome.exactTotal, true, "all pages evaluated → exact");
  assert.equal(outcome.hasMore, true);
});

test("a fully evaluated search is labelled exact even across multiple pages", async () => {
  const all = Array.from({ length: 25 }, (_, i) => row({ id: `r${i}` }));
  const outcome = await runPagedReservationSearch({
    fetchPage: pager(all),
    predicate: () => true,
    pageSize: 10,
    maxPages: 10,
    resultLimit: 100,
  });
  assert.equal(outcome.total, 25);
  assert.equal(outcome.exactTotal, true);
  assert.equal(outcome.hasMore, false);
});

test("a capped walk is labelled INEXACT — never presented as a true total", async () => {
  const all = Array.from({ length: 50 }, (_, i) => row({ id: `r${i}` }));
  const outcome = await runPagedReservationSearch({
    fetchPage: pager(all),
    predicate: () => true,
    pageSize: 10,
    maxPages: 3, // stops with candidates remaining
    resultLimit: 100,
  });
  assert.equal(outcome.total, 30, "only evaluated pages count");
  assert.equal(outcome.exactTotal, false, "capped search must not claim exactness");
});

test("roomId survives the paged walk into the result rows", async () => {
  const all = [row({ id: "a", roomId: "room-42" }), row({ id: "b", roomId: null })];
  const outcome = await runPagedReservationSearch({
    fetchPage: pager(all),
    predicate: () => true,
    pageSize: 10,
    maxPages: 2,
    resultLimit: 10,
  });
  assert.equal(outcome.rows[0].roomId, "room-42");
  assert.equal(outcome.rows[1].roomId, null);
});
