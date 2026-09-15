import test from "node:test";
import assert from "node:assert/strict";
import { addDays, defaultStay, isValidDate, nightsBetween, parseChildAges, parseStayQuery, stayToQuery } from "../lib/website/stay";

const TODAY = "2026-09-15";

test("date helpers reject impossible dates", () => {
  assert.equal(isValidDate("2026-09-15"), true);
  assert.equal(isValidDate("2026-02-30"), false);
  assert.equal(isValidDate("15.09.2026"), false);
  assert.equal(addDays("2026-12-31", 1), "2027-01-01");
  assert.equal(nightsBetween("2026-09-15", "2026-09-18"), 3);
});

test("a stay without dates is not a search — the site shows its booking bar", () => {
  const parsed = parseStayQuery({ adults: "3", children: "4,9" }, { today: TODAY });
  assert.equal(parsed.stay, null);
  assert.equal(parsed.adults, 3);
  assert.deepEqual(parsed.childAges, [4, 9]);
  assert.equal(parsed.rooms, 1);
});

test("a stay from the URL is normalized and never lands in the past", () => {
  const parsed = parseStayQuery(
    { check_in: "2020-01-01", check_out: "2020-01-05", adults: "99", rooms: "50", children: "2,17,44,x" },
    { today: TODAY },
  );
  assert.equal(parsed.stay?.checkIn, TODAY); // past arrival is pulled to today
  assert.ok((parsed.stay?.checkOut ?? "") > TODAY);
  assert.equal(parsed.stay?.adults, 12); // clamped
  assert.equal(parsed.stay?.rooms, 5); // clamped
  assert.deepEqual(parsed.stay?.childAges, [2, 17]); // invalid ages dropped
});

test("a missing or broken checkout becomes one night", () => {
  const parsed = parseStayQuery({ check_in: "2026-10-01", check_out: "2026-09-01" }, { today: TODAY });
  assert.deepEqual(parsed.stay, { checkIn: "2026-10-01", checkOut: "2026-10-02", adults: 2, childAges: [], rooms: 1 });
});

test("child ages parse from every separator a guest might type", () => {
  assert.deepEqual(parseChildAges("4, 9;11 3"), [4, 9, 11, 3]);
  assert.deepEqual(parseChildAges(""), []);
  assert.deepEqual(parseChildAges("1,2,3,4,5,6,7,8"), [1, 2, 3, 4, 5, 6]); // capped
});

test("the default stay is bookable and round-trips through the query", () => {
  const stay = defaultStay(TODAY);
  assert.equal(stay.checkIn, "2026-09-16");
  assert.equal(stay.checkOut, "2026-09-17");
  assert.deepEqual(stayToQuery(stay), { check_in: "2026-09-16", check_out: "2026-09-17", adults: "2" });
  assert.deepEqual(parseStayQuery(stayToQuery(stay), { today: TODAY }).stay, stay);
});
