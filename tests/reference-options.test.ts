import test from "node:test";
import assert from "node:assert/strict";
import {
  composeLabel,
  createStaleGuard,
  dedupeById,
  filterOptions,
  findOption,
  isSelectedInactive,
  selectableOptions,
  sortForDisplay,
  upsertOption,
} from "../lib/reference-management/options";
import type { ReferenceOption } from "../lib/reference-management/types";

const opt = (id: string, label: string, active = true): ReferenceOption => ({ id, label, active });

test("a newly created record is appended and can then be selected", () => {
  const before = [opt("1", "Alpha"), opt("2", "Beta")];
  const after = upsertOption(before, opt("3", "Gamma"));
  assert.equal(after.length, 3);
  assert.deepEqual(after.map((o) => o.id), ["1", "2", "3"]);
  assert.equal(findOption(after, "3")?.label, "Gamma");
});

test("an edited record keeps its id and position, refreshing its label", () => {
  const before = [opt("1", "Alpha"), opt("2", "Beta")];
  const after = upsertOption(before, { id: "1", label: "Alpha Renamed", active: true });
  assert.equal(after.length, 2);
  assert.equal(after[0].id, "1");
  assert.equal(after[0].label, "Alpha Renamed");
});

test("active options sort first; a selected inactive option is never dropped", () => {
  const options = [opt("1", "Active A"), opt("2", "Inactive B", false), opt("3", "Active C")];
  const sorted = sortForDisplay(options);
  assert.deepEqual(sorted.map((o) => o.id), ["1", "3", "2"]);
  // Inactive, non-selected → hidden from NEW selection.
  assert.deepEqual(selectableOptions(options).map((o) => o.id), ["1", "3"]);
  // …but a currently-selected inactive option stays visible.
  assert.deepEqual(selectableOptions(options, "2").map((o) => o.id), ["1", "3", "2"]);
  assert.equal(isSelectedInactive(options, "2"), true);
  assert.equal(isSelectedInactive(options, "1"), false);
});

test("dedupeById keeps the first occurrence (freshest merged upstream)", () => {
  const options = [opt("1", "First"), opt("1", "Stale copy"), opt("2", "Other")];
  const deduped = dedupeById(options);
  assert.deepEqual(deduped.map((o) => o.id), ["1", "2"]);
  assert.equal(deduped[0].label, "First");
});

test("filterOptions matches label, code and subtitle case-insensitively", () => {
  const options: ReferenceOption[] = [
    { id: "1", label: "Booking.com", code: "BKG", subtitle: "OTA", active: true },
    { id: "2", label: "Direct", code: "DIR", subtitle: "Walk-in", active: true },
  ];
  assert.deepEqual(filterOptions(options, "book").map((o) => o.id), ["1"]);
  assert.deepEqual(filterOptions(options, "dir").map((o) => o.id), ["2"]);
  assert.deepEqual(filterOptions(options, "ota").map((o) => o.id), ["1"]);
  assert.equal(filterOptions(options, "zzz").length, 0);
});

test("composeLabel joins code + name, dedupes and trims", () => {
  assert.equal(composeLabel("BB", "Bed & Breakfast"), "BB · Bed & Breakfast");
  assert.equal(composeLabel("", "Only name"), "Only name");
  assert.equal(composeLabel(null, "Only name"), "Only name");
  assert.equal(composeLabel("SAME", "SAME"), "SAME");
});

test("stale guard drops out-of-order responses", () => {
  const guard = createStaleGuard();
  const first = guard.next();
  const second = guard.next();
  // The newer request is current; the older resolves late and must be dropped.
  assert.equal(guard.isCurrent(second), true);
  assert.equal(guard.isCurrent(first), false);
});
