import assert from "node:assert/strict";
import test from "node:test";
import { buildCleaningDigestMail, digestByRecipient, localHour, type DigestJob } from "../lib/vacation-rentals/cleaning-digest";
import { getTurnoverStrings } from "../lib/vacation-rentals/turnover-i18n";
import { planTurnovers } from "../lib/vacation-rentals/turnover";

const labels = getTurnoverStrings("de").mail;
const jobs = planTurnovers(
  [
    { id: "a", roomId: "r1", start: "2026-10-01", end: "2026-10-03", source: "reservation", label: "Anna" },
    { id: "b", roomId: "r1", start: "2026-10-03", end: "2026-10-05", source: "channel", label: "Airbnb" },
    { id: "c", roomId: "r2", start: "2026-10-01", end: "2026-10-03", source: "reservation", label: "Ben" },
    { id: "d", roomId: "r3", start: "2026-10-01", end: "2026-10-03", source: "reservation", label: "Cem" },
  ],
  "2026-10-03",
  "2026-10-03",
);
const property = (name: string, email: string | null) => ({ name, address: "Seestraße 1, 9871 Seeboden", access_code: "4711", check_in_time: "15:00", check_out_time: "10:00", cleaning_email: email });

test("digestByRecipient: assignee first, else the Objekt e-mail; done and unreachable jobs skipped", () => {
  const byRoom = new Map(jobs.map((j) => [j.roomId, j]));
  const items: DigestJob[] = [
    { job: byRoom.get("r1")!, unit: "W1", property: property("Haus See", "putz@firma.at"), assigneeEmail: "Maria@Example.com", status: "pending" },
    { job: byRoom.get("r2")!, unit: "W2", property: property("Haus See", "putz@firma.at"), assigneeEmail: null, status: "pending" },
    { job: byRoom.get("r3")!, unit: "W3", property: property("Haus Berg", null), assigneeEmail: null, status: "pending" },
  ];
  const out = digestByRecipient(items, labels);
  assert.deepEqual([...out.keys()].sort(), ["maria@example.com", "putz@firma.at"]);
  const maria = out.get("maria@example.com")!;
  assert.equal(maria[0].urgent, true);
  assert.equal(maria[0].window, "10:00–15:00");
  assert.equal(maria[0].nextArrival, "nächste Anreise 2026-10-03");
  assert.equal(out.get("putz@firma.at")![0].window, "ab 10:00");
  const none = digestByRecipient([{ ...items[0], status: "done" }], labels);
  assert.equal(none.size, 0);
});

test("digest mail escapes and carries the code", () => {
  const mail = buildCleaningDigestMail({
    hotelName: "Verwaltung <X>",
    dateLabel: "Samstag, 03.10.",
    lines: [{ unit: "W1", propertyName: "Haus", address: "A & B", window: "10:00–15:00", nextArrival: "x", accessCode: "4711", urgent: true }],
    t: labels,
  });
  assert.equal(mail.subject, "Reinigung Samstag, 03.10.: 1 Wohnungen");
  assert.match(mail.html, /A &amp; B/);
  assert.match(mail.html, /Verwaltung &lt;X&gt;/);
  assert.match(mail.text, /Code: 4711/);
  assert.match(mail.text, /DRINGEND/);
});

test("localHour in the hotel time zone", () => {
  assert.equal(localHour(new Date("2026-07-01T15:30:00Z"), "Europe/Vienna"), 17);
  assert.equal(localHour(new Date("2026-12-01T15:30:00Z"), "Europe/Vienna"), 16);
  assert.equal(localHour(new Date("2026-12-01T15:30:00Z"), "Bad/Zone"), 15);
});
