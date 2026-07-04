import test from "node:test";
import assert from "node:assert/strict";
import {
  readGuestRequirements,
  anyGuestRequirement,
  collectNewGuestFields,
  EMPTY_GUEST_REQUIREMENTS,
} from "../lib/front-office/guest-requirements";

function settingsWith(guest: Record<string, unknown>) {
  return { hotelDefinition: { guest } };
}

test("readGuestRequirements maps the guest flags from settings", () => {
  const req = readGuestRequirements(
    settingsWith({
      gReqEmail: true,
      gReqPhone: true,
      gReqTcknOrPassport: true,
      gReqBirthDate: true,
      gReqGender: true,
      gReqNationality: true,
      gReqPhoneOrEmailOrId: true,
    }),
  );
  assert.deepEqual(req, {
    email: true,
    phone: true,
    phoneOrEmailOrId: true,
    idDocument: true,
    birthDate: true,
    gender: true,
    nationality: true,
  });
});

test("readGuestRequirements is all-false for missing/garbage settings", () => {
  assert.deepEqual(readGuestRequirements(undefined), EMPTY_GUEST_REQUIREMENTS);
  assert.deepEqual(readGuestRequirements(null), EMPTY_GUEST_REQUIREMENTS);
  assert.deepEqual(readGuestRequirements("nope"), EMPTY_GUEST_REQUIREMENTS);
  assert.deepEqual(
    readGuestRequirements(settingsWith({ gReqEmail: "yes" })),
    EMPTY_GUEST_REQUIREMENTS,
  );
});

test("anyGuestRequirement is false only when nothing is required", () => {
  assert.equal(anyGuestRequirement(EMPTY_GUEST_REQUIREMENTS), false);
  assert.equal(
    anyGuestRequirement({ ...EMPTY_GUEST_REQUIREMENTS, phone: true }),
    true,
  );
});

const read = (values: Record<string, string>) => (key: string) =>
  values[key] ?? "";

test("collectNewGuestFields enforces required phone and email", () => {
  const req = { ...EMPTY_GUEST_REQUIREMENTS, phone: true, email: true };
  const missing = collectNewGuestFields(read({}), req);
  assert.ok("error" in missing);

  const ok = collectNewGuestFields(
    read({ guest_phone: "+49 30 123", guest_email: "a@b.de" }),
    req,
  );
  assert.ok("fields" in ok);
  if ("fields" in ok) {
    assert.equal(ok.fields.phone, "+49 30 123");
    assert.equal(ok.fields.email, "a@b.de");
  }
});

test("collectNewGuestFields rejects an invalid email", () => {
  const req = { ...EMPTY_GUEST_REQUIREMENTS, email: true };
  const bad = collectNewGuestFields(read({ guest_email: "not-an-email" }), req);
  assert.ok("error" in bad);
});

test("phoneOrEmailOrId needs at least one of the three", () => {
  const req = { ...EMPTY_GUEST_REQUIREMENTS, phoneOrEmailOrId: true };
  assert.ok("error" in collectNewGuestFields(read({}), req));
  assert.ok(
    "fields" in
      collectNewGuestFields(read({ guest_document_number: "P123" }), req),
  );
});

test("collectNewGuestFields defaults document_type when a number is given", () => {
  const result = collectNewGuestFields(
    read({ guest_document_number: "P1234567" }),
    EMPTY_GUEST_REQUIREMENTS,
  );
  assert.ok("fields" in result);
  if ("fields" in result) {
    assert.equal(result.fields.document_number, "P1234567");
    assert.equal(result.fields.document_type, "id_card");
  }
});

test("collectNewGuestFields returns all-null when nothing is entered", () => {
  const result = collectNewGuestFields(read({}), EMPTY_GUEST_REQUIREMENTS);
  assert.ok("fields" in result);
  if ("fields" in result) {
    assert.deepEqual(result.fields, {
      email: null,
      phone: null,
      date_of_birth: null,
      nationality: null,
      gender: null,
      document_type: null,
      document_number: null,
    });
  }
});

test("collectNewGuestFields validates the gender enum", () => {
  const req = { ...EMPTY_GUEST_REQUIREMENTS, gender: true };
  assert.ok("error" in collectNewGuestFields(read({ guest_gender: "x" }), req));
  assert.ok(
    "fields" in
      collectNewGuestFields(read({ guest_gender: "female" }), req),
  );
});
