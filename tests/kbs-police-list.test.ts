import test from "node:test";
import assert from "node:assert/strict";
import { buildKbsLists, citizenship, isValidTckn, kbsCsvRows, kbsIssues, type KbsOccupant } from "../lib/kbs/police-list";
import { buildCsvContent } from "../lib/front-office/csv";

const D = "2026-09-24";
// 10000000146 is the widely published valid test T.C. number.
const VALID_TCKN = "10000000146";

test("T.C. Kimlik No checksum", () => {
  assert.equal(isValidTckn(VALID_TCKN), true);
  assert.equal(isValidTckn("10000000147"), false);
  assert.equal(isValidTckn("00000000146"), false);
  assert.equal(isValidTckn("1000000014"), false);
  assert.equal(isValidTckn(" 100 0000 0146 "), true);
  assert.equal(isValidTckn(null), false);
});

test("citizenship accepts codes, names, demonyms and Turkish aliases", () => {
  for (const v of ["TR", "Turkish", "Türkiye", "turkey", "T.C.", "TC", "Türk"]) assert.equal(citizenship(v), "tr", v);
  for (const v of ["German", "DE", "Austria"]) assert.equal(citizenship(v), "foreign", v);
  assert.equal(citizenship(""), "unknown");
  assert.equal(citizenship(null), "unknown");
});

const complete = { first_name: "Ayşe", last_name: "Yılmaz", gender: "female", date_of_birth: "1990-01-01", nationality: "Turkish", document_type: "id", document_number: VALID_TCKN };

test("identity checks: TR citizens need a valid TCKN, foreigners a document number", () => {
  assert.deepEqual(kbsIssues(complete), []);
  assert.deepEqual(kbsIssues({ ...complete, document_number: "12345678901" }), ["tckn_invalid"]);
  assert.deepEqual(kbsIssues({ ...complete, nationality: "German", document_number: "C01X00T47" }), []);
  assert.deepEqual(kbsIssues({ ...complete, nationality: "German", document_number: "" }), ["document_number"]);
  assert.deepEqual(
    kbsIssues({ first_name: "", last_name: null, gender: "not_specified", date_of_birth: null, nationality: null, document_type: null, document_number: null }),
    ["first_name", "last_name", "birth_date", "gender", "nationality", "document_number"],
  );
});

function occ(id: string, partial: Partial<KbsOccupant>): KbsOccupant {
  return {
    stayGuestId: id,
    reservationId: `r-${id}`,
    reservationStatus: "checked_in",
    occupantStatus: "IN_HOUSE",
    role: "PRIMARY",
    arrivalDate: "2026-09-22",
    departureDate: "2026-09-26",
    roomNumber: "101",
    guest: complete,
    ...partial,
  };
}

test("builds arrival, departure and in-house lists for the date", () => {
  const lists = buildKbsLists(
    [
      occ("stay", {}),
      occ("arrived", { arrivalDate: D, roomNumber: "205" }),
      occ("arrived-2", { arrivalDate: D, roomNumber: "12", guest: { ...complete, document_number: "bad" } }),
      occ("left", { reservationStatus: "checked_out", occupantStatus: "DEPARTED", departureDate: D }),
      occ("early-leaver", { occupantStatus: "DEPARTED", departureDate: D, roomNumber: "300" }),
      occ("expected", { reservationStatus: "confirmed", occupantStatus: "EXPECTED", arrivalDate: D }),
      occ("removed", { occupantStatus: "REMOVED", arrivalDate: D }),
      occ("future", { arrivalDate: "2026-09-25" }),
    ],
    D,
  );
  assert.deepEqual(lists.arrivals.map((r) => r.stayGuestId), ["arrived-2", "arrived"]);
  assert.deepEqual(lists.departures.map((r) => r.stayGuestId), ["left", "early-leaver"]);
  assert.deepEqual(lists.inHouse.map((r) => r.stayGuestId), ["arrived-2", "stay", "arrived"]);
  assert.equal(lists.incomplete, 1);
});

test("CSV keeps TCKN and passport in separate columns and is injection-safe", () => {
  const lists = buildKbsLists(
    [occ("tr", { arrivalDate: D }), occ("de", { arrivalDate: D, roomNumber: "102", guest: { ...complete, first_name: "=HYPERLINK()", nationality: "German", document_number: "C01X00T47" } })],
    D,
  );
  const rows = kbsCsvRows(lists.arrivals, "arrival");
  assert.equal(rows[0][4], VALID_TCKN);
  assert.equal(rows[0][5], "");
  assert.equal(rows[1][4], "");
  assert.equal(rows[1][5], "C01X00T47");
  const csv = buildCsvContent(["h"], rows);
  assert.match(csv, /"'=HYPERLINK\(\)"/);
});
