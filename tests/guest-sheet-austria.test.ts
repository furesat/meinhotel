import test from "node:test";
import assert from "node:assert/strict";
import { isAustrianNationality, missingAustrianGuestSheetFields, missingGuestCardFieldsFor } from "../lib/guest-cards/status";

const base = {
  legal_first_name: "Anna",
  legal_last_name: "Huber",
  birth_date: "1985-04-02",
  arrival_date: "2026-09-25",
  departure_date: "2026-09-28",
};
const address = { address_line: "Hauptstraße 1", zip: "6020", city: "Innsbruck", country: "AT" };

test("an Austrian main guest needs the residence, but no travel document", () => {
  assert.deepEqual(missingAustrianGuestSheetFields({ role: "PRIMARY", ...base, nationality: "Österreich", ...address }), []);
  assert.deepEqual(missingAustrianGuestSheetFields({ role: "PRIMARY", ...base, nationality: "AT" }), ["address_line", "zip", "city", "country"]);
});

test("a foreign main guest also needs type, number, issue date and authority of the document", () => {
  assert.deepEqual(
    missingAustrianGuestSheetFields({ role: "PRIMARY", ...base, nationality: "German", ...address, document_type: "Reisepass", document_number: "C01X00T47" }),
    ["document_issue_date", "document_issued_by"],
  );
  assert.deepEqual(
    missingAustrianGuestSheetFields({
      role: "PRIMARY", ...base, nationality: "Turkish", ...address,
      document_type: "Passport", document_number: "U123", document_issue_date: "2020-01-01", document_issued_by: "TR",
    }),
    [],
  );
});

test("accompanying persons only need name, birth date and nationality", () => {
  assert.deepEqual(missingAustrianGuestSheetFields({ role: "ACCOMPANYING", ...base, nationality: "German" }), []);
  assert.deepEqual(missingAustrianGuestSheetFields({ role: "CHILD", ...base, birth_date: null, age_at_checkin: 6, nationality: "German" }), []);
  assert.deepEqual(missingAustrianGuestSheetFields({ role: "CHILD", ...base, birth_date: null, nationality: null }), ["birth_date_or_age_at_checkin", "nationality"]);
});

test("the rule set follows the hotel's country", () => {
  const card = { role: "PRIMARY", ...base, nationality: "Österreich", ...address };
  assert.deepEqual(missingGuestCardFieldsFor("AT", card), []);
  // The generic (non-AT) rules keep asking every adult for a document.
  assert.deepEqual(missingGuestCardFieldsFor("TR", card), ["document_type", "document_number"]);
  assert.equal(isAustrianNationality("austrian"), true);
  assert.equal(isAustrianNationality("German"), false);
});

test("a draft card proposes its empty fields from the profile and never overwrites the card", async () => {
  const { proposeFromProfile } = await import("../lib/guest-cards/payload");
  const profile = { first_name: "Anna", last_name: "Huber-Neu", date_of_birth: "1990-05-01", nationality: "AT", country: "AT", city: null };
  const draft = { completion_status: "DRAFT", legal_first_name: "Anna", legal_last_name: "Huber", birth_date: null, nationality: "", country: null, city: null };
  const { card, proposed } = proposeFromProfile(draft, profile);
  assert.deepEqual(proposed, ["birth_date", "nationality", "country"]);
  assert.equal(card.legal_last_name, "Huber", "what stands on the card stays");
  assert.equal(card.birth_date, "1990-05-01");
  assert.equal(draft.birth_date, null, "the stored card is not changed");
  for (const completion_status of ["COMPLETED", "VERIFIED"])
    assert.deepEqual(proposeFromProfile({ ...draft, completion_status }, profile).proposed, [], completion_status);
  assert.deepEqual(proposeFromProfile(draft, null).proposed, []);
});
