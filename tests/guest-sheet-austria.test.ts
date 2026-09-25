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
