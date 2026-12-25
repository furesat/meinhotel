import test from "node:test";
import assert from "node:assert/strict";
import { isServerRedirect } from "../lib/navigation/redirect-error";

test("only a redirect from a server action is swallowed", () => {
  assert.equal(isServerRedirect(Object.assign(new Error("NEXT_REDIRECT"), { digest: "NEXT_REDIRECT;replace;/reservations;303;" })), true);
  assert.equal(isServerRedirect(new Error("NEXT_REDIRECT")), false);
  assert.equal(isServerRedirect(Object.assign(new Error("x"), { digest: "1234567" })), false);
  assert.equal(isServerRedirect(null), false);
});
