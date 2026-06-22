import test from "node:test";
import assert from "node:assert/strict";
import { parseGuestName, hasGuestName } from "../lib/front-office/guest-name";

test("parseGuestName splits 'First Last'", () => {
  assert.deepEqual(parseGuestName("Anna Müller"), {
    firstName: "Anna",
    lastName: "Müller",
  });
});

test("parseGuestName keeps multi-word last names", () => {
  assert.deepEqual(parseGuestName("Jean Luc Picard"), {
    firstName: "Jean",
    lastName: "Luc Picard",
  });
});

test("parseGuestName handles 'Last, First'", () => {
  assert.deepEqual(parseGuestName("Müller, Anna"), {
    firstName: "Müller",
    lastName: "Anna",
  });
});

test("parseGuestName tolerates a single token", () => {
  assert.deepEqual(parseGuestName("Cher"), {
    firstName: "Cher",
    lastName: "",
  });
});

test("parseGuestName returns empty for blank input", () => {
  assert.deepEqual(parseGuestName("   "), { firstName: "", lastName: "" });
});

test("hasGuestName reflects whether any part is present", () => {
  assert.equal(hasGuestName(parseGuestName("Anna")), true);
  assert.equal(hasGuestName(parseGuestName("")), false);
});
