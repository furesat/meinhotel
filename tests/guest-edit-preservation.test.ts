import test from "node:test";
import assert from "node:assert/strict";
import {
  RECEPTION_GUEST_EDIT_COLUMNS,
  RECEPTION_GUEST_PRESERVED_COLUMNS,
  buildReceptionGuestPatch,
} from "../lib/front-office/guest-edit";

// #5 — editing a guest's phone/email from the reservation dialog must never
// alter nationality, birth date, gender, document data, address or notes. The
// server action builds its UPDATE payload from this pure builder; proving the
// builder excludes those columns proves the preservation guarantee.

test("the patch writes only the six compact-editor columns", () => {
  const patch = buildReceptionGuestPatch({
    firstName: "Ada",
    lastName: "Lovelace",
    email: "ada@calc.example",
    phone: "+44 20 7946 0000",
  });
  assert.deepEqual(Object.keys(patch).sort(), [...RECEPTION_GUEST_EDIT_COLUMNS].sort());
});

test("no preserved profile column ever appears in the patch", () => {
  const patch = buildReceptionGuestPatch({
    firstName: "Ada",
    lastName: "Lovelace",
    email: "new@calc.example",
    phone: "+44 111",
    city: "London",
    companyName: "Analytical Engines",
  });
  for (const preserved of RECEPTION_GUEST_PRESERVED_COLUMNS) {
    assert.ok(!(preserved in patch), `${preserved} is never written`);
  }
});

test("changing only phone/email leaves the name+company fields as given", () => {
  const patch = buildReceptionGuestPatch({
    firstName: "Ada",
    lastName: "Lovelace",
    companyName: "AE",
    email: "changed@calc.example",
    phone: "+44 222",
    city: "London",
  });
  assert.equal(patch.email, "changed@calc.example");
  assert.equal(patch.phone, "+44 222");
  assert.equal(patch.first_name, "Ada");
  assert.equal(patch.last_name, "Lovelace");
  assert.equal(patch.company_name, "AE");
  assert.equal(patch.city, "London");
});

test("required name columns coerce to empty string; optional blanks become null", () => {
  const patch = buildReceptionGuestPatch({ firstName: "  ", lastName: "", companyName: "Firm", email: "  ", phone: "" });
  assert.equal(patch.first_name, "");
  assert.equal(patch.last_name, "");
  assert.equal(patch.company_name, "Firm");
  assert.equal(patch.email, null);
  assert.equal(patch.phone, null);
  assert.equal(patch.city, null);
});

test("the preserved set and the editable set do not overlap", () => {
  const editable = new Set(RECEPTION_GUEST_EDIT_COLUMNS as readonly string[]);
  for (const preserved of RECEPTION_GUEST_PRESERVED_COLUMNS) {
    assert.ok(!editable.has(preserved), `${preserved} is not editable`);
  }
});
