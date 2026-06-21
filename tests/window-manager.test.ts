import test from "node:test";
import assert from "node:assert/strict";
import { initialWindowManagerState, topWindow, windowReducer, type WindowManagerState } from "../lib/windows/manager";

function open(state: WindowManagerState, id: string) {
  return windowReducer(state, { kind: "open", window: { id, type: "info", title: id } });
}

test("opening windows stacks them with increasing z and cascade", () => {
  let s = initialWindowManagerState;
  s = open(s, "a");
  s = open(s, "b");
  assert.equal(s.windows.length, 2);
  assert.ok(s.windows[1].z > s.windows[0].z);
  assert.notEqual(s.windows[0].x, s.windows[1].x); // cascaded
});

test("re-opening an existing id focuses instead of duplicating", () => {
  let s = open(initialWindowManagerState, "a");
  s = open(s, "b");
  const before = s.windows.length;
  s = open(s, "a"); // re-open a
  assert.equal(s.windows.length, before);
  assert.equal(topWindow(s)?.id, "a");
});

test("minimize hides from top; restore brings it back on top", () => {
  let s = open(initialWindowManagerState, "a");
  s = open(s, "b");
  s = windowReducer(s, { kind: "minimize", id: "b" });
  assert.equal(topWindow(s)?.id, "a");
  s = windowReducer(s, { kind: "restore", id: "b" });
  assert.equal(topWindow(s)?.id, "b");
  assert.equal(s.windows.find((w) => w.id === "b")?.state, "normal");
});

test("toggleMaximize switches between maximized and normal", () => {
  let s = open(initialWindowManagerState, "a");
  s = windowReducer(s, { kind: "toggleMaximize", id: "a" });
  assert.equal(s.windows[0].state, "maximized");
  s = windowReducer(s, { kind: "toggleMaximize", id: "a" });
  assert.equal(s.windows[0].state, "normal");
});

test("move updates position only for normal windows", () => {
  let s = open(initialWindowManagerState, "a");
  s = windowReducer(s, { kind: "move", id: "a", x: 200, y: 150 });
  assert.deepEqual([s.windows[0].x, s.windows[0].y], [200, 150]);
  s = windowReducer(s, { kind: "toggleMaximize", id: "a" });
  s = windowReducer(s, { kind: "move", id: "a", x: 999, y: 999 });
  assert.deepEqual([s.windows[0].x, s.windows[0].y], [200, 150]); // ignored while maximized
});

test("close and closeAll remove windows", () => {
  let s = open(initialWindowManagerState, "a");
  s = open(s, "b");
  s = windowReducer(s, { kind: "close", id: "a" });
  assert.deepEqual(s.windows.map((w) => w.id), ["b"]);
  s = windowReducer(s, { kind: "closeAll" });
  assert.equal(s.windows.length, 0);
  assert.equal(topWindow(s), null);
});
