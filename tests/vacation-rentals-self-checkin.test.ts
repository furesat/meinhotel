import assert from "node:assert/strict";
import test from "node:test";
import { accessCodeGate, checkinFieldsFor, registrationComplete, sanitizeCheckinCard, zonedInstant, CHECKIN_TOKEN } from "../lib/vacation-rentals/self-checkin";
import { buildCheckinLinkMail } from "../lib/vacation-rentals/checkin-mail";
import { resolveCheckinLanguage } from "../lib/vacation-rentals/self-checkin-i18n";

test("zonedInstant converts Vienna wall-clock time across DST", () => {
  assert.equal(zonedInstant("2026-07-01", "15:00", "Europe/Vienna").toISOString(), "2026-07-01T13:00:00.000Z"); // CEST
  assert.equal(zonedInstant("2026-12-01", "15:00", "Europe/Vienna").toISOString(), "2026-12-01T14:00:00.000Z"); // CET
  assert.equal(zonedInstant("2026-03-29", "12:00", "Europe/Vienna").toISOString(), "2026-03-29T10:00:00.000Z"); // DST day
  assert.equal(zonedInstant("2026-07-01", "15:00", "Not/AZone").toISOString(), "2026-07-01T13:00:00.000Z"); // falls back to Vienna
});

const base = {
  arrivalDate: "2026-07-10",
  departureDate: "2026-07-14",
  checkInTime: "15:00",
  timeZone: "Europe/Vienna",
  revealHours: 24,
  reservationStatus: "confirmed",
  cards: [{ completion_status: "COMPLETED" }, { completion_status: "VERIFIED" }],
  hasCode: true,
};

test("accessCodeGate: registration first, then the lead time", () => {
  // reveal = 2026-07-09 15:00 Vienna = 13:00Z
  assert.deepEqual(accessCodeGate({ ...base, now: new Date("2026-07-09T13:00:00Z") }), { visible: true });
  const early = accessCodeGate({ ...base, now: new Date("2026-07-09T12:59:00Z") });
  assert.equal(early.visible, false);
  assert.equal(!early.visible && early.reason, "too_early");
  assert.equal(!early.visible && early.revealAt?.toISOString(), "2026-07-09T13:00:00.000Z");
  const draft = accessCodeGate({ ...base, now: new Date("2026-07-10T14:00:00Z"), cards: [{ completion_status: "COMPLETED" }, { completion_status: "DRAFT" }] });
  assert.equal(!draft.visible && draft.reason, "registration");
  assert.equal(!accessCodeGate({ ...base, now: new Date("2026-07-10T14:00:00Z"), cards: [] }).visible, true);
});

test("accessCodeGate: no code, cancelled, departed, in house", () => {
  const now = new Date("2026-07-10T14:00:00Z");
  const reason = (g: ReturnType<typeof accessCodeGate>) => (g.visible ? "visible" : g.reason);
  assert.equal(reason(accessCodeGate({ ...base, now, hasCode: false })), "no_code");
  assert.equal(reason(accessCodeGate({ ...base, now, reservationStatus: "cancelled" })), "cancelled");
  assert.equal(reason(accessCodeGate({ ...base, now: new Date("2026-07-15T00:00:00Z") })), "departed");
  // Already checked in: visible regardless of lead time.
  assert.equal(reason(accessCodeGate({ ...base, now: new Date("2026-07-01T00:00:00Z"), reservationStatus: "checked_in" })), "visible");
  // Bad time string falls back to 15:00; 0 lead hours = exactly at check-in.
  assert.equal(reason(accessCodeGate({ ...base, now: new Date("2026-07-10T12:59:00Z"), checkInTime: "late", revealHours: 0 })), "too_early");
  assert.equal(reason(accessCodeGate({ ...base, now: new Date("2026-07-10T13:00:00Z"), checkInTime: "late", revealHours: 0 })), "visible");
});

test("registrationComplete needs at least one card, all done", () => {
  assert.equal(registrationComplete([]), false);
  assert.equal(registrationComplete([{ completion_status: "COMPLETED" }]), true);
  assert.equal(registrationComplete([{ completion_status: "COMPLETED" }, { completion_status: "DRAFT" }]), false);
});

test("checkinFieldsFor: main guest gives residence and document, companions the person fields", () => {
  assert.ok(checkinFieldsFor("PRIMARY").includes("document_issued_by"));
  assert.ok(checkinFieldsFor("PAYER").includes("address_line"));
  assert.deepEqual(checkinFieldsFor("ACCOMPANYING"), ["legal_first_name", "legal_last_name", "birth_date", "nationality"]);
  assert.deepEqual(checkinFieldsFor("CHILD"), checkinFieldsFor("ACCOMPANYING"));
});

test("sanitizeCheckinCard keeps only allowed, valid, non-empty values", () => {
  const out = sanitizeCheckinCard(
    "ACCOMPANYING",
    { legal_first_name: "  Anna  Maria ", legal_last_name: "", birth_date: "2031-01-01", nationality: "de", document_number: "X1", address_line: "Street" },
    "2026-07-01",
  );
  assert.deepEqual(out, { legal_first_name: "Anna Maria", nationality: "DE" });
  const main = sanitizeCheckinCard(
    "PRIMARY",
    { birth_date: "1980-02-30", document_type: "Reisepass", document_issue_date: "2020-05-01", country: "Deutschland", document_issued_by: "x".repeat(300) },
    "2026-07-01",
  );
  assert.equal(main.birth_date, undefined); // not a real date
  assert.equal(main.document_type, "Reisepass");
  assert.equal(main.document_issue_date, "2020-05-01");
  assert.equal(main.country, "Deutschland");
  assert.equal(main.document_issued_by?.length, 160);
  assert.equal(sanitizeCheckinCard("PRIMARY", { document_type: "<script>" }, "2026-07-01").document_type, undefined);
});

test("checkin token format and language resolution", () => {
  assert.ok(CHECKIN_TOKEN.test("ab".repeat(20)));
  assert.ok(!CHECKIN_TOKEN.test("AB".repeat(20)));
  assert.ok(!CHECKIN_TOKEN.test("../etc/passwd"));
  assert.equal(resolveCheckinLanguage("en", "de"), "en");
  assert.equal(resolveCheckinLanguage("xx", "tr"), "tr");
  assert.equal(resolveCheckinLanguage(null, null), "de");
});

test("buildCheckinLinkMail escapes names and carries the link", () => {
  const mail = buildCheckinLinkMail({ language: "de", hotelName: "Alpin <Haus>", guestName: "A&B", arrival: "10.07.2026", url: "https://app.fures.tech/checkin/abc" });
  assert.match(mail.subject, /Alpin <Haus>/);
  assert.match(mail.html, /Alpin &lt;Haus&gt;/);
  assert.match(mail.html, /A&amp;B/);
  assert.match(mail.text, /https:\/\/app\.fures\.tech\/checkin\/abc/);
  assert.match(mail.text, /10\.07\.2026/);
});
