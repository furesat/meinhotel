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

test("the patch writes ONLY the fields the editor presented (never an absent one)", () => {
  // A compact/primary editor presents name + contact but no nationality/DOB.
  const patch = buildReceptionGuestPatch({
    firstName: "Ada",
    lastName: "Lovelace",
    email: "ada@calc.example",
    phone: "+44 20 7946 0000",
  });
  assert.deepEqual(Object.keys(patch).sort(), ["email", "first_name", "last_name", "phone"]);
  // Every written key is a legal editable column.
  const editable = new Set(RECEPTION_GUEST_EDIT_COLUMNS as readonly string[]);
  for (const key of Object.keys(patch)) assert.ok(editable.has(key), `${key} is editable`);
});

test("a child editor's explicit nationality/DOB edit writes ONLY those (plus name)", () => {
  const patch = buildReceptionGuestPatch({
    firstName: "Mini",
    lastName: "Child",
    nationality: "TR",
    dateOfBirth: "2018-04-12",
  });
  assert.deepEqual(Object.keys(patch).sort(), ["date_of_birth", "first_name", "last_name", "nationality"]);
  assert.equal(patch.nationality, "TR");
  assert.equal(patch.date_of_birth, "2018-04-12");
  // Contact was NOT presented → never written → preserved.
  assert.ok(!("email" in patch));
  assert.ok(!("phone" in patch));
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

test("required name columns coerce to empty string; presented blanks become null; absent fields are omitted", () => {
  const patch = buildReceptionGuestPatch({ firstName: "  ", lastName: "", companyName: "Firm", email: "  ", phone: "" });
  assert.equal(patch.first_name, "");
  assert.equal(patch.last_name, "");
  assert.equal(patch.company_name, "Firm");
  assert.equal(patch.email, null, "presented blank e-mail → null");
  assert.equal(patch.phone, null, "presented blank phone → null");
  assert.ok(!("city" in patch), "an unpresented field is omitted (preserved), not nulled");
});

test("the preserved set and the editable set do not overlap", () => {
  const editable = new Set(RECEPTION_GUEST_EDIT_COLUMNS as readonly string[]);
  for (const preserved of RECEPTION_GUEST_PRESERVED_COLUMNS) {
    assert.ok(!editable.has(preserved), `${preserved} is not editable`);
  }
});
