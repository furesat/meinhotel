// Data-grid selection semantics (click / Ctrl / Shift / right-click).
import test from "node:test";
import assert from "node:assert/strict";
import {
  applyCheckboxToggle,
  applyRightClick,
  applyRowClick,
  applySelectAllVisible,
  EMPTY_SELECTION,
  pruneSelection,
} from "../lib/front-office/table-selection";

const IDS = ["a", "b", "c", "d", "e"];

test("single click selects exactly the row and sets the anchor", () => {
  const s1 = applyRowClick(EMPTY_SELECTION, "b", IDS);
  assert.deepEqual(s1, { selected: ["b"], anchor: "b" });
  const s2 = applyRowClick(s1, "d", IDS);
  assert.deepEqual(s2.selected, ["d"]);
});

test("Ctrl/Cmd-click toggles membership without dropping others", () => {
  let s = applyRowClick(EMPTY_SELECTION, "a", IDS);
  s = applyRowClick(s, "c", IDS, { ctrl: true });
  assert.deepEqual(s.selected, ["a", "c"]);
  s = applyRowClick(s, "a", IDS, { ctrl: true });
  assert.deepEqual(s.selected, ["c"]);
});

test("Shift-click selects the contiguous range from the anchor (both directions)", () => {
  let s = applyRowClick(EMPTY_SELECTION, "b", IDS);
  s = applyRowClick(s, "d", IDS, { shift: true });
  assert.deepEqual(s.selected, ["b", "c", "d"]);
  s = applyRowClick(s, "a", IDS, { shift: true }); // anchor preserved at b
  assert.deepEqual(s.selected, ["a", "b"]);
});

test("right-click on an unselected row makes it the sole target", () => {
  const start = applyRowClick(EMPTY_SELECTION, "a", IDS);
  const { state, targetIds } = applyRightClick(start, "d");
  assert.deepEqual(targetIds, ["d"]);
  assert.deepEqual(state.selected, ["d"]);
});

test("right-click INSIDE a multi-selection preserves it and targets all of it", () => {
  let s = applyRowClick(EMPTY_SELECTION, "a", IDS);
  s = applyRowClick(s, "c", IDS, { ctrl: true });
  const { state, targetIds } = applyRightClick(s, "c");
  assert.deepEqual(targetIds, ["a", "c"]);
  assert.deepEqual(state.selected, ["a", "c"]);
});

test("checkbox toggle is independent of plain-click replacement", () => {
  let s = applyCheckboxToggle(EMPTY_SELECTION, "a");
  s = applyCheckboxToggle(s, "b");
  assert.deepEqual(s.selected, ["a", "b"]);
  s = applyCheckboxToggle(s, "a");
  assert.deepEqual(s.selected, ["b"]);
});

test("select-all toggles all visible rows and clears them when complete", () => {
  let s = applySelectAllVisible(EMPTY_SELECTION, ["a", "b", "c"]);
  assert.deepEqual(s.selected, ["a", "b", "c"]);
  s = applySelectAllVisible(s, ["a", "b", "c"]);
  assert.deepEqual(s.selected, []);
});

test("pruneSelection drops ids missing from the refreshed list", () => {
  const s = pruneSelection({ selected: ["a", "zombie"], anchor: "zombie" }, new Set(IDS));
  assert.deepEqual(s, { selected: ["a"], anchor: null });
});
