import test from "node:test";
import assert from "node:assert/strict";
import { isStaleDeploymentError, shouldReloadAfter } from "../lib/system/stale-deployment";

test("recognises errors caused by an outdated build", () => {
  assert.equal(isStaleDeploymentError(new Error("Loading chunk 4944 failed.\n(error: https://app/_next/static/chunks/x.js)")), true);
  assert.equal(isStaleDeploymentError(new Error('Server Action "40064628e0e546424ce691ca59a2b1744c9750106e" was not found on the server.')), true);
  assert.equal(isStaleDeploymentError(Object.assign(new Error("x"), { name: "ChunkLoadError" })), true);
  assert.equal(isStaleDeploymentError("Failed to fetch dynamically imported module: https://a/b.js"), true);
  assert.equal(isStaleDeploymentError(new Error("Cannot read properties of undefined")), false);
  assert.equal(isStaleDeploymentError(null), false);
});

test("reloads at most once per minute", () => {
  assert.equal(shouldReloadAfter(null, 1_000_000), true);
  assert.equal(shouldReloadAfter(1_000_000, 1_030_000), false);
  assert.equal(shouldReloadAfter(1_000_000, 1_061_000), true);
  assert.equal(shouldReloadAfter(NaN, 5), true);
});
