import test from "node:test";
import assert from "node:assert/strict";
import {
  readGuestDuplicateChecks,
  anyGuestDuplicateCheck,
  guestDuplicateRules,
  findGuestDuplicateError,
  EMPTY_GUEST_DUPLICATE_CHECKS,
} from "../lib/guests/duplicates";

function settingsWith(guest: Record<string, unknown>) {
  return { hotelDefinition: { guest } };
}

test("readGuestDuplicateChecks maps the duplicate toggles", () => {
  assert.deepEqual(
    readGuestDuplicateChecks(settingsWith({ gDupPhone: true, gDupEmail: true, gDupPassport: true })),
    { phone: true, email: true, passport: true },
  );
});

test("readGuestDuplicateChecks is all-false for missing/garbage settings", () => {
  assert.deepEqual(readGuestDuplicateChecks(undefined), EMPTY_GUEST_DUPLICATE_CHECKS);
  assert.deepEqual(readGuestDuplicateChecks(null), EMPTY_GUEST_DUPLICATE_CHECKS);
  assert.deepEqual(readGuestDuplicateChecks(settingsWith({ gDupEmail: "yes" })), EMPTY_GUEST_DUPLICATE_CHECKS);
});

test("anyGuestDuplicateCheck reflects whether any toggle is on", () => {
  assert.equal(anyGuestDuplicateCheck(EMPTY_GUEST_DUPLICATE_CHECKS), false);
  assert.equal(anyGuestDuplicateCheck({ ...EMPTY_GUEST_DUPLICATE_CHECKS, passport: true }), true);
});

test("guestDuplicateRules only emits enabled checks with a value", () => {
  const checks = { phone: true, email: true, passport: false };
  const rules = guestDuplicateRules(checks, { email: "a@b.de", phone: "  ", documentNumber: "P123" });
  assert.deepEqual(
    rules.map((r) => r.column),
    ["email"], // phone blank, passport check off
  );
});

// A tiny in-memory stand-in for the supabase query builder chain used by
// findGuestDuplicateError.
function fakeSupabase(rows: Record<string, { id: string; first_name: string; last_name: string }[]>) {
  return {
    from() {
      const state = { column: "", value: "", exclude: "" };
      const chain = {
        select: () => chain,
        eq: () => chain,
        ilike: (column: string, value: string) => {
          state.column = column;
          state.value = value;
          return chain;
        },
        neq: (_column: string, value: string) => {
          state.exclude = value;
          return chain;
        },
        limit: () =>
          Promise.resolve({
            data: (rows[`${state.column}:${state.value.toLowerCase()}`] ?? []).filter((r) => r.id !== state.exclude),
            error: null,
          }),
      };
      return chain;
    },
  };
}

test("findGuestDuplicateError reports the colliding guest", async () => {
  const supabase = fakeSupabase({
    "email:a@b.de": [{ id: "g1", first_name: "Anna", last_name: "Müller" }],
  });
  const message = await findGuestDuplicateError(
    supabase,
    "hotel-1",
    { phone: false, email: true, passport: false },
    { email: "A@B.de" },
  );
  assert.ok(message && message.includes("Anna Müller"));
});

test("findGuestDuplicateError passes when there is no collision", async () => {
  const supabase = fakeSupabase({});
  const message = await findGuestDuplicateError(
    supabase,
    "hotel-1",
    { phone: true, email: true, passport: true },
    { email: "new@b.de", phone: "+49 1", documentNumber: "P9" },
  );
  assert.equal(message, null);
});

test("findGuestDuplicateError ignores the excluded (own) guest id", async () => {
  const supabase = fakeSupabase({
    "phone:+49 30": [{ id: "self", first_name: "Anna", last_name: "Müller" }],
  });
  const message = await findGuestDuplicateError(
    supabase,
    "hotel-1",
    { phone: true, email: false, passport: false },
    { phone: "+49 30" },
    "self",
  );
  assert.equal(message, null);
});

test("findGuestDuplicateError skips checks with no captured value", async () => {
  let queried = false;
  const supabase = {
    from() {
      queried = true;
      throw new Error("should not query");
    },
  };
  const message = await findGuestDuplicateError(
    supabase,
    "hotel-1",
    { phone: true, email: true, passport: true },
    { email: "", phone: null, documentNumber: undefined },
  );
  assert.equal(message, null);
  assert.equal(queried, false);
});
