// Canonical guest-selection model — the rules that keep the reception dialog's
// visible guest label and the bound guest id from ever drifting apart.
import test from "node:test";
import assert from "node:assert/strict";
import {
  createStaleGuard,
  filterGuests,
  guestDisplayName,
  guestSecondaryLine,
  guestSelectionProblem,
  mergeGuestResults,
  normalizeSearchText,
  toSelectedGuest,
  type GuestSearchRow,
} from "../lib/front-office/guest-selection";

const HOTEL = "aaaaaaaa-0000-0000-0000-00000000000a";

function guest(partial: Partial<GuestSearchRow> & { id: string }): GuestSearchRow {
  return {
    first_name: null,
    last_name: null,
    company_name: null,
    email: null,
    phone: null,
    city: null,
    ...partial,
  };
}

// ── Normalization (Turkish + German) ─────────────────────────────────────────

test("normalizeSearchText folds Turkish and German characters", () => {
  assert.equal(normalizeSearchText("MÜLLER"), "muller");
  assert.equal(normalizeSearchText("İstanbul"), "istanbul");
  assert.equal(normalizeSearchText("IŞIK"), "isik");
  assert.equal(normalizeSearchText("Straße"), "strasse");
  assert.equal(normalizeSearchText("Çağla  Öztürk"), "cagla ozturk");
  assert.equal(normalizeSearchText("  a\t b  "), "a b");
});

// ── Display names ────────────────────────────────────────────────────────────

test("guestDisplayName prefers person, then company, then e-mail", () => {
  assert.equal(guestDisplayName({ first_name: "Ada", last_name: "Lovelace" }), "Ada Lovelace");
  assert.equal(guestDisplayName({ first_name: null, last_name: null, company_name: "Acme GmbH" }), "Acme GmbH");
  assert.equal(guestDisplayName({ first_name: "", last_name: "", email: "x@y.z" }), "x@y.z");
  assert.equal(guestDisplayName({}), "Misafir");
});

test("guestSecondaryLine joins available contact parts to distinguish duplicates", () => {
  assert.equal(
    guestSecondaryLine({ email: "a@b.c", phone: "+43 1 234", city: "Wien" }),
    "a@b.c · +43 1 234 · Wien",
  );
  assert.equal(guestSecondaryLine({ email: null, phone: "555", city: null }), "555");
  assert.equal(guestSecondaryLine({}), "");
});

// ── Canonical selection object ───────────────────────────────────────────────

test("toSelectedGuest binds id, hotel and label atomically", () => {
  const selected = toSelectedGuest(
    guest({ id: "g1", hotel_id: HOTEL, first_name: " Ada ", last_name: "Lovelace", email: "ada@x.io" }),
    HOTEL,
  );
  assert.equal(selected.id, "g1");
  assert.equal(selected.hotelId, HOTEL);
  assert.equal(selected.firstName, "Ada");
  assert.equal(selected.displayName, "Ada Lovelace");
});

test("toSelectedGuest carries profile nationality and date of birth for slot prefill", () => {
  const selected = toSelectedGuest(
    guest({ id: "g2", hotel_id: HOTEL, first_name: "Mini", last_name: "Child", nationality: "TR", date_of_birth: "2018-04-12" }),
    HOTEL,
  );
  assert.equal(selected.nationality, "TR");
  assert.equal(selected.dateOfBirth, "2018-04-12");
  // Absent profile fields normalize to null (not undefined) so slot prefill is clean.
  const bare = toSelectedGuest(guest({ id: "g3", hotel_id: HOTEL, first_name: "Ada" }), HOTEL);
  assert.equal(bare.nationality, null);
  assert.equal(bare.dateOfBirth, null);
});

test("guestSelectionProblem enforces id-present and same-hotel invariants", () => {
  assert.equal(guestSelectionProblem(null, HOTEL), "missing");
  const g = toSelectedGuest(guest({ id: "g1", hotel_id: HOTEL, first_name: "Ada" }), HOTEL);
  assert.equal(guestSelectionProblem(g, HOTEL), null);
  assert.equal(guestSelectionProblem({ ...g, id: "  " }, HOTEL), "missing");
  assert.equal(guestSelectionProblem({ ...g, hotelId: "other-hotel" }, HOTEL), "cross_hotel");
});

// ── Filtering ────────────────────────────────────────────────────────────────

const GUESTS: GuestSearchRow[] = [
  guest({ id: "g1", first_name: "Ada", last_name: "Lovelace", email: "ada@calc.io", city: "London" }),
  guest({ id: "g2", first_name: "Ada", last_name: "Lovelace", email: "ada2@other.io", phone: "+90 555 111 2233" }),
  guest({ id: "g3", first_name: "Grace", last_name: "Hopper", email: "grace@navy.mil" }),
  guest({ id: "g4", first_name: "Çağla", last_name: "Öztürk", phone: "0555 999 8877" }),
  guest({ id: "g5", first_name: null, last_name: null, company_name: "Acme Reisen GmbH", email: "office@acme.de" }),
];

test("filterGuests matches first, last and full name", () => {
  assert.deepEqual(filterGuests(GUESTS, "grace").map((g) => g.id), ["g3"]);
  assert.deepEqual(filterGuests(GUESTS, "hopper").map((g) => g.id), ["g3"]);
  assert.deepEqual(filterGuests(GUESTS, "grace hopper").map((g) => g.id), ["g3"]);
});

test("filterGuests keeps duplicate names distinguishable as separate id rows", () => {
  const hits = filterGuests(GUESTS, "ada lovelace");
  assert.deepEqual(hits.map((g) => g.id).sort(), ["g1", "g2"]);
  // Their secondary lines differ, so the receptionist can tell them apart.
  const lines = hits.map((g) => guestSecondaryLine(g));
  assert.notEqual(lines[0], lines[1]);
});

test("filterGuests matches company name and e-mail", () => {
  assert.deepEqual(filterGuests(GUESTS, "acme").map((g) => g.id), ["g5"]);
  assert.deepEqual(filterGuests(GUESTS, "office@acme").map((g) => g.id), ["g5"]);
});

test("filterGuests matches phones on digits regardless of formatting", () => {
  assert.deepEqual(filterGuests(GUESTS, "5551112233").map((g) => g.id), ["g2"]);
  assert.deepEqual(filterGuests(GUESTS, "555 999").map((g) => g.id), ["g4"]);
});

test("filterGuests is Turkish-case and diacritic insensitive", () => {
  assert.deepEqual(filterGuests(GUESTS, "cagla ozturk").map((g) => g.id), ["g4"]);
  assert.deepEqual(filterGuests(GUESTS, "ÇAĞLA").map((g) => g.id), ["g4"]);
});

test("filterGuests normalizes whitespace and never returns duplicate ids", () => {
  const doubled = [...GUESTS, guest({ id: "g3", first_name: "Grace", last_name: "Hopper" })];
  const hits = filterGuests(doubled, "  grace   hopper ");
  assert.deepEqual(hits.map((g) => g.id), ["g3"]);
});

test("filterGuests returns nothing for an empty query and respects the limit", () => {
  assert.deepEqual(filterGuests(GUESTS, "   "), []);
  assert.equal(filterGuests(GUESTS, "a", 2).length, 2);
});

// ── Merging local + server results ───────────────────────────────────────────

test("mergeGuestResults dedupes by id with server rows winning", () => {
  const server = [guest({ id: "g1", first_name: "Ada", email: "fresh@x.io" })];
  const local = [guest({ id: "g1", first_name: "Ada", email: "stale@x.io" }), guest({ id: "g9", first_name: "New" })];
  const merged = mergeGuestResults(server, local);
  assert.deepEqual(merged.map((g) => g.id), ["g1", "g9"]);
  assert.equal(merged[0].email, "fresh@x.io");
});

// ── Stale-response protection ────────────────────────────────────────────────

test("createStaleGuard drops responses of superseded requests", () => {
  const guard = createStaleGuard();
  const first = guard.next();
  const second = guard.next();
  assert.equal(guard.isCurrent(first), false, "older request must be stale");
  assert.equal(guard.isCurrent(second), true, "newest request stays current");
  const third = guard.next();
  assert.equal(guard.isCurrent(second), false);
  assert.equal(guard.isCurrent(third), true);
});
