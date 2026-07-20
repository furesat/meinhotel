// Advanced filter engine: whitelisted fields/operators, pure evaluation,
// AND/OR nesting, date windows and overlap semantics.
import test from "node:test";
import assert from "node:assert/strict";
import {
  buildQuickView,
  countActiveConditions,
  describeCondition,
  evaluateFilterGroup,
  RESERVATION_QUICK_VIEWS,
  validateFilterGroup,
  type FilterableReservationRow,
  type ReservationFilterCondition,
  type ReservationFilterGroup,
} from "../lib/front-office/reservation-filters";

const TODAY = "2036-06-10"; // a Tuesday

function row(partial: Partial<FilterableReservationRow> & { id: string }): FilterableReservationRow {
  return {
    status: "confirmed",
    checkIn: "2036-06-10",
    checkOut: "2036-06-12",
    nights: 2,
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

let n = 0;
function cond(field: string, operator: ReservationFilterCondition["operator"], value?: unknown, valueTo?: unknown): ReservationFilterCondition {
  n += 1;
  return { id: `c${n}`, field, operator, value, valueTo };
}
function and(...conditions: (ReservationFilterCondition | ReservationFilterGroup)[]): ReservationFilterGroup {
  n += 1;
  return { id: `g${n}`, combinator: "and", conditions };
}
function or(...conditions: (ReservationFilterCondition | ReservationFilterGroup)[]): ReservationFilterGroup {
  n += 1;
  return { id: `g${n}`, combinator: "or", conditions };
}
const match = (g: ReservationFilterGroup, r: FilterableReservationRow) => evaluateFilterGroup(r, g, TODAY);

// ── text ─────────────────────────────────────────────────────────────────────
test("text operators: equals, contains, starts/ends, negations, TR-insensitive", () => {
  const r = row({ id: "1", guest: "Çağla Öztürk" });
  assert.ok(match(and(cond("guest", "eq", "çağla öztürk")), r));
  assert.ok(match(and(cond("guest", "contains", "ozturk")), r));
  assert.ok(match(and(cond("guest", "starts_with", "cagla")), r));
  assert.ok(match(and(cond("guest", "ends_with", "öztürk")), r));
  assert.ok(!match(and(cond("guest", "not_contains", "ozturk")), r));
  assert.ok(match(and(cond("guest", "neq", "ada")), r));
});

test("text in/not-in lists and empty/not-empty", () => {
  const r = row({ id: "1", channel: "Booking" });
  assert.ok(match(and(cond("channel", "in", ["Booking", "Expedia"])), r));
  assert.ok(!match(and(cond("channel", "not_in", ["Booking"])), r));
  assert.ok(match(and(cond("nationality", "not_empty")), r));
  assert.ok(match(and(cond("nationality", "is_empty")), row({ id: "2", nationality: null })));
});

// ── number / money ───────────────────────────────────────────────────────────
test("number operators: gt/gte/lt/lte/eq/between/not_between", () => {
  const r = row({ id: "1", nights: 5, adults: 2, children: 1 });
  assert.ok(match(and(cond("nights", "between", 3, 7)), r));
  assert.ok(!match(and(cond("nights", "not_between", 3, 7)), r));
  assert.ok(match(and(cond("adults", "eq", 2)), r));
  assert.ok(match(and(cond("children", "gt", 0)), r));
  assert.ok(match(and(cond("nights", "gte", 5)), r));
  assert.ok(!match(and(cond("nights", "lt", 5)), r));
  assert.ok(match(and(cond("nights", "lte", 5)), r));
});

test("money operators work on cents (balance > 0, >= 50000)", () => {
  const paid = row({ id: "1", balanceCents: 0 });
  const owing = row({ id: "2", balanceCents: 50_000 });
  const g = and(cond("balance", "gt", 0));
  assert.ok(!match(g, paid));
  assert.ok(match(g, owing));
  assert.ok(match(and(cond("balance", "gte", 50_000)), owing));
});

// ── dates ────────────────────────────────────────────────────────────────────
test("date operators: on / before / after / on_or_after / between", () => {
  const r = row({ id: "1", checkIn: "2036-06-10" });
  assert.ok(match(and(cond("check_in", "on", "2036-06-10")), r));
  assert.ok(match(and(cond("check_in", "on_or_after", "2036-06-10")), r));
  assert.ok(!match(and(cond("check_in", "before", "2036-06-10")), r));
  assert.ok(match(and(cond("check_in", "after", "2036-06-09")), r));
  assert.ok(match(and(cond("check_in", "between", "2036-06-01", "2036-06-30")), r));
  assert.ok(match(and(cond("check_in", "not_between", "2036-07-01", "2036-07-31")), r));
});

test("relative date windows: today / tomorrow / this_week / next_7_days / last_n_days", () => {
  assert.ok(match(and(cond("check_in", "today")), row({ id: "1", checkIn: TODAY })));
  assert.ok(!match(and(cond("check_in", "today")), row({ id: "2", checkIn: "2036-06-11" })));
  assert.ok(match(and(cond("check_in", "tomorrow")), row({ id: "3", checkIn: "2036-06-11" })));
  assert.ok(match(and(cond("check_in", "this_week")), row({ id: "4", checkIn: "2036-06-15" }))); // Sunday same week
  assert.ok(!match(and(cond("check_in", "this_week")), row({ id: "5", checkIn: "2036-06-16" }))); // next Monday
  assert.ok(match(and(cond("check_in", "next_7_days")), row({ id: "6", checkIn: "2036-06-16" })));
  assert.ok(match(and(cond("created_at", "last_n_days", 15)), row({ id: "7", createdAt: "2036-06-01T09:00:00Z" })));
  assert.ok(!match(and(cond("created_at", "last_n_days", 5)), row({ id: "8", createdAt: "2036-06-01T09:00:00Z" })));
});

test("stay-overlap semantics: check_in < end AND check_out > start (checkout day free)", () => {
  const g = and(cond("stay", "overlaps", "2036-06-10", "2036-06-15"));
  assert.ok(match(g, row({ id: "1", checkIn: "2036-06-08", checkOut: "2036-06-11" }))); // spans start
  assert.ok(match(g, row({ id: "2", checkIn: "2036-06-14", checkOut: "2036-06-20" }))); // spans end
  assert.ok(!match(g, row({ id: "3", checkIn: "2036-06-01", checkOut: "2036-06-10" }))); // ends AT start → free
  assert.ok(!match(g, row({ id: "4", checkIn: "2036-06-16", checkOut: "2036-06-20" }))); // after window
  // this_month overlap
  const m = and(cond("stay", "this_month"));
  assert.ok(match(m, row({ id: "5", checkIn: "2036-05-20", checkOut: "2036-06-02" })));
  assert.ok(!match(m, row({ id: "6", checkIn: "2036-05-20", checkOut: "2036-06-01" }))); // checkout on the 1st → no night in June
});

// ── enum / boolean ───────────────────────────────────────────────────────────
test("enum is / is-not / any-of / none-of on status", () => {
  const r = row({ id: "1", status: "checked_in" });
  assert.ok(match(and(cond("status", "eq", "checked_in")), r));
  assert.ok(match(and(cond("status", "neq", "cancelled")), r));
  assert.ok(match(and(cond("status", "in", ["confirmed", "checked_in"])), r));
  assert.ok(!match(and(cond("status", "not_in", ["checked_in"])), r));
});

test("boolean yes/no on vip, has_room, has_balance, folio_locked", () => {
  const r = row({ id: "1", vip: true, roomNumber: null, balanceCents: 100, folioLocked: true });
  assert.ok(match(and(cond("vip", "is_true")), r));
  assert.ok(match(and(cond("has_room", "is_false")), r));
  assert.ok(match(and(cond("has_balance", "is_true")), r));
  assert.ok(match(and(cond("folio_locked", "is_true")), r));
  assert.ok(!match(and(cond("blacklist", "is_true")), r));
});

// ── combinators ──────────────────────────────────────────────────────────────
test("AND requires all; OR requires any; nested groups compose", () => {
  const r = row({ id: "1", status: "confirmed", nights: 5, vip: false });
  assert.ok(match(and(cond("status", "eq", "confirmed"), cond("nights", "gt", 3)), r));
  assert.ok(!match(and(cond("status", "eq", "confirmed"), cond("vip", "is_true")), r));
  assert.ok(match(or(cond("vip", "is_true"), cond("nights", "gt", 3)), r));
  // (status=confirmed AND (vip OR nights between 3..7))
  const nested = and(cond("status", "eq", "confirmed"), or(cond("vip", "is_true"), cond("nights", "between", 3, 7)));
  assert.ok(match(nested, r));
  assert.ok(!match(nested, row({ id: "2", status: "confirmed", nights: 10, vip: false })));
});

test("disabled conditions are skipped; empty group matches everything", () => {
  const disabled = { ...cond("vip", "is_true"), disabled: true };
  const g = and(disabled, cond("status", "eq", "confirmed"));
  assert.ok(match(g, row({ id: "1", vip: false })));
  assert.equal(countActiveConditions(g), 1);
  assert.ok(match(and(), row({ id: "2" })));
});

// ── validation ───────────────────────────────────────────────────────────────
test("validation rejects unknown fields and invalid operators", () => {
  assert.match(validateFilterGroup(and(cond("evil_field", "eq", "x")))[0].message, /Bilinmeyen alan/);
  assert.match(validateFilterGroup(and(cond("nights", "contains", "3")))[0].message, /geçersiz operatör/i);
  assert.match(validateFilterGroup(and(cond("guest", "today")))[0].message, /geçersiz operatör/i);
});

test("validation enforces well-formed values and bounded nesting", () => {
  assert.ok(validateFilterGroup(and(cond("check_in", "on", "not-a-date"))).length > 0);
  assert.ok(validateFilterGroup(and(cond("nights", "between", 3))).length > 0); // missing valueTo
  assert.ok(validateFilterGroup(and(cond("status", "in", []))).length > 0); // empty list
  assert.equal(validateFilterGroup(and(cond("balance", "gt", 0))).length, 0);
  const tooDeep = and(and(and(and(cond("vip", "is_true")))));
  assert.ok(validateFilterGroup(tooDeep).length > 0);
});

// ── quick views ──────────────────────────────────────────────────────────────
test("quick views are real filter ASTs and evaluate correctly", () => {
  for (const view of RESERVATION_QUICK_VIEWS) {
    const group = buildQuickView(view.id, TODAY);
    assert.ok(group, view.id);
    assert.equal(validateFilterGroup(group!).length, 0, `${view.id} must validate`);
  }
  const arrivals = buildQuickView("arrivals-today", TODAY)!;
  assert.ok(match(arrivals, row({ id: "1", checkIn: TODAY, status: "confirmed" })));
  assert.ok(!match(arrivals, row({ id: "2", checkIn: "2036-06-11", status: "confirmed" })));
  const openBal = buildQuickView("open-balances", TODAY)!;
  assert.ok(match(openBal, row({ id: "3", balanceCents: 500 })));
  assert.ok(!match(openBal, row({ id: "4", balanceCents: 500, status: "cancelled" })));
  const unassigned = buildQuickView("unassigned", TODAY)!;
  assert.ok(match(unassigned, row({ id: "5", roomNumber: null })));
  assert.ok(!match(unassigned, row({ id: "6", roomNumber: "101" })));
});

test("describeCondition renders readable chips (money in major units)", () => {
  assert.match(describeCondition(cond("balance", "gt", 50_000)), /Açık bakiye büyüktür 500/);
  assert.match(describeCondition(cond("status", "in", ["confirmed", "no_show"])), /Onaylı, No-Show/);
  assert.match(describeCondition(cond("check_in", "today")), /Giriş tarihi: bugün/);
  assert.match(describeCondition(cond("nights", "between", 3, 7)), /3 – 7/);
});

// ── review follow-up: stay interval whitelist + safety ───────────────────────
import {
  isFilterGroup,
  migrateLegacyFilterGroup,
  operatorLabelFor,
  operatorsForField,
  STAY_INTERVAL_OPERATORS,
} from "../lib/front-office/reservation-filters";

test("stay offers ONLY interval-compatible operators (no scalar date ops)", () => {
  const offered = operatorsForField("stay");
  assert.deepEqual(offered, STAY_INTERVAL_OPERATORS);
  for (const scalar of ["on", "not_on", "before", "on_or_before", "after", "on_or_after", "is_empty", "not_empty", "between"]) {
    assert.ok(!offered.includes(scalar as never), `${scalar} must not be offered for stay`);
  }
});

test("scalar operators remain valid for check_in / check_out / created_at", () => {
  for (const field of ["check_in", "check_out", "created_at"]) {
    const offered = operatorsForField(field);
    for (const scalar of ["on", "before", "on_or_after", "between"]) {
      assert.ok(offered.includes(scalar as never), `${field} must offer ${scalar}`);
    }
    assert.equal(validateFilterGroup(and(cond(field, "on", "2036-06-10"))).length, 0);
  }
});

test("unsupported scalar stay operators are rejected by validation", () => {
  for (const scalar of ["on", "before", "after", "on_or_before", "on_or_after", "not_on", "between"]) {
    const errors = validateFilterGroup(and(cond("stay", scalar as never, "2036-06-10", "2036-06-12")));
    assert.ok(errors.length > 0, `stay + ${scalar} must be invalid`);
  }
  assert.equal(validateFilterGroup(and(cond("stay", "overlaps", "2036-06-10", "2036-06-12"))).length, 0);
});

test("stay not_between is the exact negation of the overlap", () => {
  const window: [string, string] = ["2036-06-10", "2036-06-15"];
  const overlap = and(cond("stay", "overlaps", ...window));
  const negation = and(cond("stay", "not_between", ...window));
  const cases = [
    row({ id: "1", checkIn: "2036-06-08", checkOut: "2036-06-11" }),
    row({ id: "2", checkIn: "2036-06-01", checkOut: "2036-06-10" }), // checkout AT start → free
    row({ id: "3", checkIn: "2036-06-14", checkOut: "2036-06-20" }),
    row({ id: "4", checkIn: "2036-06-16", checkOut: "2036-06-20" }),
  ];
  for (const r of cases) {
    assert.equal(match(negation, r), !match(overlap, r), `negation must invert for ${r.id}`);
  }
});

test("stay operator labels are interval-accurate (no containment wording)", () => {
  assert.equal(operatorLabelFor("stay", "overlaps"), "aralıkla çakışır");
  assert.equal(operatorLabelFor("stay", "not_between"), "aralıkla çakışmaz");
  assert.equal(operatorLabelFor("check_in", "between"), "arasında"); // scalar fields unchanged
});

test("legacy stay conditions migrate where unambiguous and drop otherwise", () => {
  const legacy = and(
    cond("stay", "on", "2036-06-10"),
    cond("stay", "not_on", "2036-06-11"),
    cond("stay", "between", "2036-06-01", "2036-06-05"),
    cond("stay", "before", "2036-06-01"),
    cond("check_in", "on", "2036-06-10"),
  );
  const migrated = migrateLegacyFilterGroup(legacy);
  const ops = migrated.conditions.map((c) => (isFilterGroup(c) ? "group" : `${c.field}:${c.operator}`));
  assert.deepEqual(ops, ["stay:overlaps", "stay:not_between", "stay:overlaps", "check_in:on"]);
  assert.equal(validateFilterGroup(migrated).length, 0, "migrated AST must validate");
  // stay+on → overlap of exactly that day
  const dayOverlap = migrated.conditions[0] as ReservationFilterCondition;
  assert.equal(dayOverlap.valueTo, "2036-06-10");
  assert.ok(match({ ...legacy, conditions: [dayOverlap] }, row({ id: "1", checkIn: "2036-06-09", checkOut: "2036-06-11" })));
});

test("malformed AST nodes (null / non-object) fail safely everywhere", () => {
  const dirty = {
    id: "g",
    combinator: "and" as const,
    conditions: [null, 42, cond("vip", "is_true")] as never,
  };
  assert.ok(validateFilterGroup(dirty).length > 0, "validation reports malformed nodes");
  assert.equal(match(dirty, row({ id: "1", vip: true })), true, "evaluation skips malformed nodes");
  assert.equal(countActiveConditions(dirty), 1);
  const cleaned = migrateLegacyFilterGroup(dirty);
  assert.equal(cleaned.conditions.length, 1);
});

test("last_n_days with missing/invalid value never crashes and matches nothing", () => {
  const g = and(cond("created_at", "last_n_days", undefined));
  assert.equal(match(g, row({ id: "1" })), false);
  const gStay = and(cond("stay", "last_n_days", "abc"));
  assert.equal(match(gStay, row({ id: "2" })), false);
});
