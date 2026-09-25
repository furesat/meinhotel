import assert from "node:assert/strict";
import test from "node:test";
import { dueCheckinLinks, ownerStatementDue } from "../lib/vacation-rentals/automation";
import { guestCardPayload, withoutAustrianColumns } from "../lib/guest-cards/payload";

const c = (id: string, over: Partial<Parameters<typeof dueCheckinLinks>[0][number]> = {}) => ({
  reservationId: id,
  checkIn: "2026-10-04",
  status: "confirmed",
  guestEmail: "gast@example.com",
  autoDays: 3,
  sentAt: null,
  ...over,
});

test("dueCheckinLinks: inside the lead window, once, with an e-mail", () => {
  const today = "2026-10-01";
  const due = dueCheckinLinks(
    [
      c("in-window"),
      c("today", { checkIn: "2026-10-01" }),
      c("too-far", { checkIn: "2026-10-05" }),
      c("past", { checkIn: "2026-09-30" }),
      c("off", { autoDays: null }),
      c("sent", { sentAt: "2026-09-29T10:00:00Z" }),
      c("no-mail", { guestEmail: null }),
      c("bad-mail", { guestEmail: "nope" }),
      c("in-house", { status: "checked_in" }),
      c("same-day-only", { autoDays: 0, checkIn: "2026-10-01" }),
    ],
    today,
  );
  assert.deepEqual(due.map((d) => d.reservationId), ["in-window", "today", "same-day-only"]);
});

test("ownerStatementDue: previous month, from the 2nd", () => {
  assert.deepEqual(ownerStatementDue("2026-10-01"), { due: false, month: "2026-09" });
  assert.deepEqual(ownerStatementDue("2026-10-02"), { due: true, month: "2026-09" });
  assert.deepEqual(ownerStatementDue("2027-01-15"), { due: true, month: "2026-12" });
});

test("guestCardPayload prefills from the profile and lists the missing fields", () => {
  const payload = guestCardPayload("h1", "AT", {
    id: "sg1",
    reservation_id: "r1",
    room_stay_id: "rs1",
    guest_id: "g1",
    role: "PRIMARY",
    age_at_checkin: null,
    arrival_date: "2026-10-01",
    departure_date: "2026-10-04",
    guests: { first_name: "Anna", last_name: "Huber", nationality: "DE" },
  });
  assert.equal(payload.legal_first_name, "Anna");
  assert.equal(payload.stay_guest_id, "sg1");
  assert.ok(payload.missing_required_fields.includes("birth_date"));
  assert.ok(payload.missing_required_fields.includes("document_number")); // foreign main guest
  assert.ok(!("document_issued_by" in withoutAustrianColumns(payload)));
});
