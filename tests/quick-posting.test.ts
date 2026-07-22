// Quick Posting (/pos) — pure logic + source-invariant guarantees.
//
// Covers the acceptance list: eligibility (checked-in only), locked folios,
// server-side price/tax/routing resolution, spoof-proof product mode, the
// manager-only manual gate, cross-hotel rejection, idempotency behaviour, RPC
// usage, /bar-pos being untouched, TR/DE/EN labels, and the removed /pos
// dashboard/admin sections.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  canPostManualAmount,
  filterEligibleReservations,
  isReservationEligible,
  isReservationPostable,
  matchesReservationQuery,
  parseFolioRpcResult,
  resolveManualPosting,
  resolveProductPosting,
  taxPortionCents,
  MANUAL_POSTING_ROLES,
} from "../lib/pos/quick-posting";
import { quickPostManualSchema, quickPostProductSchema } from "../lib/validations/quick-posting";

// 1. Only checked-in reservations appear by default.
test("only checked-in reservations are eligible by default", () => {
  const rows = [
    { id: "a", status: "checked_in", folio_locked: false },
    { id: "b", status: "confirmed", folio_locked: false },
    { id: "c", status: "checked_out", folio_locked: false },
    { id: "d", status: "cancelled", folio_locked: false },
  ];
  const eligible = filterEligibleReservations(rows);
  assert.deepEqual(eligible.map((r) => r.id), ["a"]);
  assert.equal(isReservationEligible({ status: "checked_in" }), true);
  assert.equal(isReservationEligible({ status: "confirmed" }), false);
});

// 2. Locked folios cannot be posted.
test("a locked folio is eligible to list but not postable", () => {
  const locked = { status: "checked_in", folio_locked: true };
  assert.equal(isReservationEligible(locked), true);
  assert.equal(isReservationPostable(locked), false);
  assert.equal(isReservationPostable({ status: "checked_in", folio_locked: false }), true);
});

// 3. Product price is resolved server-side (from the product, not the client).
// 4. Client cannot spoof price, tax, department or revenue code.
test("product posting resolves price, tax, department and revenue code from the product", () => {
  const product = {
    id: "p1",
    code: "BEER",
    name: "Beer",
    price_gross_cents: 600,
    unit_price_gross_cents: 999, // legacy column ignored in favour of price_gross_cents
    department_id: "dep-bar",
    revenue_code_id: "rc-bar",
    revenue_codes: { department_id: "dep-fallback", tax_rates: { rate_percent: 20 } },
  };
  const resolved = resolveProductPosting(product, 3);
  assert.equal(resolved.unitPriceGrossCents, 600);
  assert.equal(resolved.amountCents, 1800);
  assert.equal(resolved.taxRatePercent, 20);
  assert.equal(resolved.departmentId, "dep-bar");
  assert.equal(resolved.revenueCodeId, "rc-bar");
  assert.equal(resolved.description, "BEER · Beer");
});

test("product mode schema does NOT accept a client price/tax/department/revenue code", () => {
  const parsed = quickPostProductSchema.safeParse({
    reservation_id: "11111111-1111-4111-8111-111111111111",
    product_id: "22222222-2222-4222-8222-222222222222",
    quantity: 2,
    idempotency_key: "abcdefgh1234",
    // Hostile extra fields a tampered client might inject:
    unit_price_gross_cents: 1,
    tax_rate_percent: 0,
    department_id: "33333333-3333-4333-8333-333333333333",
    revenue_code_id: "44444444-4444-4444-8444-444444444444",
    amount: "0,01",
  });
  assert.ok(parsed.success);
  const keys = Object.keys(parsed.data);
  for (const forbidden of ["unit_price_gross_cents", "tax_rate_percent", "department_id", "revenue_code_id", "amount"]) {
    assert.ok(!keys.includes(forbidden), `${forbidden} must be dropped by the product schema`);
  }
});

test("manual posting resolves department and tax from the revenue code (never the client)", () => {
  const revenueCode = { id: "rc-1", code: "MINIBAR", name: "Minibar", department_id: "dep-9", tax_rates: { rate_percent: 10 } };
  const resolved = resolveManualPosting(revenueCode, 12000);
  assert.equal(resolved.departmentId, "dep-9");
  assert.equal(resolved.revenueCodeId, "rc-1");
  assert.equal(resolved.taxRatePercent, 10);
  assert.equal(resolved.amountCents, 12000);
});

// 5. Manual posting is rejected for staff. 6. Succeeds for manager-level roles.
test("manual amount posting is management-only", () => {
  for (const role of ["owner", "manager", "admin", "general_manager"]) {
    assert.equal(canPostManualAmount(role), true, `${role} may post manual amounts`);
  }
  for (const role of ["staff", "front_office", "housekeeping", "accounting", "", null, undefined, "ADMIN"]) {
    assert.equal(canPostManualAmount(role as string), false, `${String(role)} may NOT post manual amounts`);
  }
  assert.deepEqual([...MANUAL_POSTING_ROLES], ["owner", "admin", "general_manager", "manager"]);
});

// Validation: reject zero/negative quantity and zero/negative manual amount.
test("schemas reject non-positive quantity and non-positive manual amount", () => {
  assert.equal(
    quickPostProductSchema.safeParse({
      reservation_id: "11111111-1111-4111-8111-111111111111",
      product_id: "22222222-2222-4222-8222-222222222222",
      quantity: 0,
      idempotency_key: "abcdefgh12",
    }).success,
    false,
  );
  assert.equal(
    quickPostManualSchema.safeParse({
      reservation_id: "11111111-1111-4111-8111-111111111111",
      revenue_code_id: "22222222-2222-4222-8222-222222222222",
      amount: "0",
      description: "x",
      idempotency_key: "abcdefgh12",
    }).success,
    false,
  );
  assert.equal(
    quickPostManualSchema.safeParse({
      reservation_id: "11111111-1111-4111-8111-111111111111",
      revenue_code_id: "22222222-2222-4222-8222-222222222222",
      amount: "-5,00",
      description: "x",
      idempotency_key: "abcdefgh12",
    }).success,
    false,
  );
});

test("schemas reject a malformed idempotency key and a cross-form missing field", () => {
  assert.equal(
    quickPostProductSchema.safeParse({
      reservation_id: "11111111-1111-4111-8111-111111111111",
      product_id: "22222222-2222-4222-8222-222222222222",
      quantity: 1,
      idempotency_key: "short", // < 8 chars
    }).success,
    false,
  );
  // Missing product in product mode / missing revenue code in manual mode.
  assert.equal(quickPostProductSchema.safeParse({ reservation_id: "11111111-1111-4111-8111-111111111111", quantity: 1, idempotency_key: "abcdefgh12" }).success, false);
  assert.equal(quickPostManualSchema.safeParse({ reservation_id: "11111111-1111-4111-8111-111111111111", amount: "10", description: "x", idempotency_key: "abcdefgh12" }).success, false);
});

// 7/8. Cross-hotel ids are rejected server-side (source invariant + schema shape).
test("the server action scopes every id to the current hotel and reloads state", () => {
  const action = readFileSync("server/actions/quick-posting.ts", "utf8");
  // Reservation, product and revenue code are all re-read with .eq("hotel_id", ...).
  assert.ok(/\.eq\("hotel_id", ctx\.hotelId\)/.test(action), "ids re-scoped to the current hotel");
  assert.ok(/from\("reservations"\)[\s\S]*status, folio_locked/.test(action), "reservation status + lock reloaded server-side");
  assert.ok(/from\("products"\)/.test(action), "product reloaded server-side");
  assert.ok(/from\("revenue_codes"\)/.test(action), "revenue code reloaded server-side");
  // The current hotel id is passed to the RPC (p_hotel_id), so a cross-hotel id fails the RPC guard too.
  assert.ok(/p_hotel_id: ctx\.hotelId/.test(action), "hotel id forwarded to the RPC");
});

// 9/10. Idempotency: same key → one entry (replay), new key → new posting.
test("parseFolioRpcResult surfaces an idempotent replay vs a new creation", () => {
  const created = parseFolioRpcResult({ folio_entry_id: "fe-1", amount_cents: 1800, created: true, idempotent_replay: false });
  assert.deepEqual(created, { folioEntryId: "fe-1", created: true, idempotentReplay: false, amountCents: 1800 });
  const replay = parseFolioRpcResult({ folio_entry_id: "fe-1", created: false, idempotent_replay: true });
  assert.ok(replay);
  assert.equal(replay!.idempotentReplay, true);
  assert.equal(replay!.folioEntryId, "fe-1");
  assert.equal(parseFolioRpcResult(null), null);
  assert.equal(parseFolioRpcResult({}), null);
});

test("the client mints one stable idempotency key per attempt, retires it on success", () => {
  const client = readFileSync("components/pos/quick-posting.tsx", "utf8");
  // A ref-held token, minted once via ??= and cleared (resetToken) on success/edit.
  assert.ok(/idemToken\s*=\s*useRef/.test(client), "token held in a ref");
  assert.ok(/idemToken\.current\s*\?\?=\s*crypto\.randomUUID\(\)/.test(client), "minted once, reused on retry");
  assert.ok(/resetToken/.test(client), "token retired on success / edited posting");
  // Submit is disabled while pending — a double-click cannot create two entries.
  assert.ok(/disabled=\{!canSubmit\}/.test(client), "submit disabled unless canSubmit");
  assert.ok(/if \(pending\) return/.test(client), "re-entrancy guard on submit");
});

test("the product action forwards the idempotency key as external_ref AND idempotency key", () => {
  const action = readFileSync("server/actions/quick-posting.ts", "utf8");
  // create_product_folio_charge dedupes on external_ref, so the stable key is used for both.
  assert.ok(/p_external_ref: parsed\.data\.idempotency_key/.test(action), "external_ref = the stable key");
  assert.ok(/p_idempotency_key: parsed\.data\.idempotency_key/.test(action), "idempotency key forwarded unchanged");
  assert.ok(!/crypto\.randomUUID\(\)/.test(action), "the action never mints a key itself");
});

// 11/12. Product posting uses create_product_folio_charge; manual uses create_folio_charge.
test("Quick Posting uses the secure financial RPCs (no direct folio insert)", () => {
  const action = readFileSync("server/actions/quick-posting.ts", "utf8");
  assert.ok(/rpc\("create_product_folio_charge"/.test(action), "product mode calls create_product_folio_charge");
  assert.ok(/rpc\("create_folio_charge"/.test(action), "manual mode calls create_folio_charge");
  assert.ok(!/from\("folio_entries"[\s\S]*insert/.test(action), "never inserts folio_entries directly");
});

// 13. /bar-pos behaviour is unchanged.
test("/bar-pos operational terminal is not functionally changed", () => {
  const barPage = readFileSync("app/(pos)/bar-pos/page.tsx", "utf8");
  assert.ok(/bar-pos-app|BarPosApp/i.test(barPage), "bar-pos still mounts its terminal app");
  // The bar terminal's own quick actions remain in server/actions/pos.ts.
  const posActions = readFileSync("server/actions/pos.ts", "utf8");
  for (const fn of ["quickOpenPosCheck", "quickSettlePosCheck", "settle_pos_check_room_charge"]) {
    assert.ok(posActions.includes(fn), `${fn} still present for the bar terminal`);
  }
});

// 14. TR/DE/EN labels exist for the nav rename and the Quick Posting page.
test("TR/DE/EN navigation + page labels exist and are not mixed-language", () => {
  const i18n = readFileSync("lib/i18n.ts", "utf8");
  assert.ok(i18n.includes('pos: "Hızlı Posting"'), "TR nav = Hızlı Posting");
  assert.ok(i18n.includes('pos: "Schnellbuchung"'), "DE nav = Schnellbuchung");
  assert.ok(i18n.includes('pos: "Quick Posting"'), "EN nav = Quick Posting");
  assert.ok(i18n.includes('barPos: "Bar POS"'), "Bar POS kept distinct");
  assert.ok(i18n.includes('barPos: "Bar-POS"'), "DE Bar-POS kept distinct");
  // Old mixed labels are gone.
  assert.ok(!i18n.includes('pos: "Kasse / POS"'), "old DE POS label removed");
  assert.ok(!i18n.includes('pos: "Satış / POS"'), "old TR POS label removed");
});

test("Quick Posting page strings exist in all three languages", () => {
  const strings = readFileSync("lib/quick-posting-i18n.ts", "utf8");
  for (const key of ["eyebrow", "post", "manualRestricted", "accounting", "receiptTitle"]) {
    assert.ok(new RegExp(`${key}:`).test(strings), `${key} present`);
  }
  assert.ok(strings.includes("Hızlı Posting") && strings.includes("Schnellbuchung") && strings.includes("Quick Posting"));
});

// 15. Removed /pos dashboard/admin sections are no longer rendered.
test("the /pos page no longer renders POS dashboards, open checks, tables or outlet admin", () => {
  const page = readFileSync("app/(app)/pos/page.tsx", "utf8");
  assert.ok(/QuickPosting/.test(page), "renders the Quick Posting workflow");
  // No daily totals metrics.
  assert.ok(!/todaySales|byMethod|settledMethods/.test(page), "no daily POS totals");
  // No open-check workflow.
  assert.ok(!/openPosCheckAction|open checks|pos_checks/i.test(page), "no open-check workflow");
  // No table / outlet administration on /pos (moved to Settings).
  assert.ok(!/createPosOutletAction|createPosTableAction/.test(page), "no outlet/table admin on /pos");
  // Outlet/table admin lives in Settings → POS Definitions.
  const settings = readFileSync("app/(app)/settings/page.tsx", "utf8");
  assert.ok(/pos-definitions/.test(settings) && /PosDefinitions/.test(settings), "POS Definitions in Settings");
  assert.ok(/createPosOutletAction|createPosTableAction/.test(settings), "outlet/table admin moved into Settings");
});

// Extra: search matcher + tax preview helpers used by the page.
test("reservation search matches room number, first/last name and company", () => {
  const r = { roomNumber: "204", firstName: "Ayşe", lastName: "Yılmaz", companyName: "Acme GmbH" };
  assert.equal(matchesReservationQuery(r, "204"), true);
  assert.equal(matchesReservationQuery(r, "ayşe"), true);
  assert.equal(matchesReservationQuery(r, "yılmaz"), true);
  assert.equal(matchesReservationQuery(r, "acme"), true);
  assert.equal(matchesReservationQuery(r, "zzz"), false);
  assert.equal(matchesReservationQuery(r, ""), true);
});

test("taxPortionCents derives the tax slice of a gross amount", () => {
  assert.equal(taxPortionCents(1200, 20), 200); // 1200 gross @20% → 200 tax
  assert.equal(taxPortionCents(1000, 0), 0);
  assert.equal(taxPortionCents(0, 20), 0);
});
