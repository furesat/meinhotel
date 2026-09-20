// Quick Posting (/pos) — pure logic + source-invariant guarantees.
//
// NOTE: these are unit + source-text checks. They do NOT prove database
// behaviour (RLS, RPC role gating, registry idempotency) — that lives in the
// DB-gated tests/quick-posting-db.test.ts (skipped without PMS_TEST_DATABASE_URL).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  asQuickPostingErrorCode,
  canPostManualAmount,
  filterEligibleReservations,
  isAmountCentsInRange,
  isQuantityInRange,
  isReservationEligible,
  isReservationPostable,
  isRevenueCodePostable,
  mapRpcErrorToQuickPostingCode,
  matchesReservationQuery,
  parseFolioRpcResult,
  resolveManualPosting,
  resolveProductPosting,
  taxPortionCents,
  MANUAL_POSTING_ROLES,
  MAX_AMOUNT_CENTS,
  MAX_QUANTITY,
  type QuickPostingErrorCode,
} from "../lib/pos/quick-posting";
import { quickPostManualSchema, quickPostProductSchema } from "../lib/validations/quick-posting";
import { getQuickPostingStrings } from "../lib/quick-posting-i18n";

const ALL_ERROR_CODES: QuickPostingErrorCode[] = [
  "reservation_invalid",
  "reservation_not_in_house",
  "folio_locked",
  "product_invalid",
  "revenue_code_invalid",
  "revenue_code_unavailable",
  "quantity_invalid",
  "amount_invalid",
  "description_required",
  "idempotency_key_invalid",
  "idempotency_conflict",
  "permission_denied",
  "failed",
];

// 1. Only checked-in reservations appear by default.
test("only checked-in reservations are eligible by default", () => {
  const rows = [
    { id: "a", status: "checked_in", folio_locked: false },
    { id: "b", status: "confirmed", folio_locked: false },
    { id: "c", status: "checked_out", folio_locked: false },
    { id: "d", status: "cancelled", folio_locked: false },
  ];
  assert.deepEqual(filterEligibleReservations(rows).map((r) => r.id), ["a"]);
  assert.equal(isReservationEligible({ status: "checked_in" }), true);
  assert.equal(isReservationEligible({ status: "confirmed" }), false);
});

// 2. Locked folios cannot be posted.
test("a locked folio is eligible to list but not postable", () => {
  assert.equal(isReservationEligible({ status: "checked_in", folio_locked: true }), true);
  assert.equal(isReservationPostable({ status: "checked_in", folio_locked: true }), false);
  assert.equal(isReservationPostable({ status: "checked_in", folio_locked: false }), true);
});

// 3/4. Product price/tax/routing resolved server-side; client cannot spoof them.
test("product posting resolves price, tax, department and revenue code from the product", () => {
  const product = {
    id: "p1", code: "BEER", name: "Beer",
    price_gross_cents: 600, unit_price_gross_cents: 999,
    department_id: "dep-bar", revenue_code_id: "rc-bar",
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

test("product mode schema drops any client price/tax/department/revenue code/amount/note", () => {
  const parsed = quickPostProductSchema.safeParse({
    reservation_id: "11111111-1111-4111-8111-111111111111",
    product_id: "22222222-2222-4222-8222-222222222222",
    quantity: 2,
    idempotency_key: "abcdefgh1234",
    unit_price_gross_cents: 1, tax_rate_percent: 0,
    department_id: "33333333-3333-4333-8333-333333333333",
    revenue_code_id: "44444444-4444-4444-8444-444444444444",
    amount: "0,01", note: "spoofed note", description: "spoofed",
  });
  assert.ok(parsed.success);
  const keys = Object.keys(parsed.data);
  for (const forbidden of ["unit_price_gross_cents", "tax_rate_percent", "department_id", "revenue_code_id", "amount", "note", "description"]) {
    assert.ok(!keys.includes(forbidden), `${forbidden} must be dropped by the product schema`);
  }
});

test("manual posting resolves department and tax from the revenue code (never the client)", () => {
  const resolved = resolveManualPosting(
    { id: "rc-1", code: "MINIBAR", name: "Minibar", department_id: "dep-9", tax_rates: { rate_percent: 10 } },
    12000,
  );
  assert.equal(resolved.departmentId, "dep-9");
  assert.equal(resolved.revenueCodeId, "rc-1");
  assert.equal(resolved.taxRatePercent, 10);
  assert.equal(resolved.amountCents, 12000);
});

// 5/6/8 (role wording). Manual amount is owner/manager only — no admin/gm alias.
test("manual amount posting is owner/manager only", () => {
  for (const role of ["owner", "manager"]) assert.equal(canPostManualAmount(role), true, `${role} may post manual amounts`);
  for (const role of ["staff", "front_office", "housekeeping", "accounting", "admin", "general_manager", "", null, undefined, "OWNER"]) {
    assert.equal(canPostManualAmount(role as string), false, `${String(role)} may NOT post manual amounts`);
  }
  assert.deepEqual([...MANUAL_POSTING_ROLES], ["owner", "manager"]);
});

test("the Quick Posting manual-role set is exactly owner/manager (no admin/general_manager literal)", () => {
  const src = readFileSync("lib/pos/quick-posting.ts", "utf8");
  assert.ok(/MANUAL_POSTING_ROLES = \["owner", "manager"\]/.test(src), "role set literal is owner/manager only");
  // No admin/general_manager as a quoted role literal anywhere (prose comments may mention them).
  assert.ok(!/"admin"|'admin'|"general_manager"|'general_manager'/.test(src), "no admin/general_manager role literal");
});

// Revenue-code eligibility (finding 1).
test("a revenue code is postable only when active AND posts_to_folio", () => {
  assert.equal(isRevenueCodePostable({ is_active: true, posts_to_folio: true }), true);
  assert.equal(isRevenueCodePostable({ is_active: false, posts_to_folio: true }), false);
  assert.equal(isRevenueCodePostable({ is_active: true, posts_to_folio: false }), false);
  assert.equal(isRevenueCodePostable({ is_active: null, posts_to_folio: true }), false);
  assert.equal(isRevenueCodePostable({}), false);
});

// Numeric bounds (finding 6).
test("quantity and amount bounds reject non-positive, non-finite and out-of-range values", () => {
  assert.equal(isQuantityInRange(1), true);
  assert.equal(isQuantityInRange(MAX_QUANTITY), true);
  assert.equal(isQuantityInRange(MAX_QUANTITY + 1), false);
  assert.equal(isQuantityInRange(0), false);
  assert.equal(isQuantityInRange(-1), false);
  assert.equal(isQuantityInRange(Number.POSITIVE_INFINITY), false);
  assert.equal(isQuantityInRange(Number.NaN), false);
  assert.equal(isAmountCentsInRange(1), true);
  assert.equal(isAmountCentsInRange(MAX_AMOUNT_CENTS), true);
  assert.equal(isAmountCentsInRange(MAX_AMOUNT_CENTS + 1), false);
  assert.equal(isAmountCentsInRange(0), false);
  assert.equal(isAmountCentsInRange(-100), false);
  assert.equal(isAmountCentsInRange(1.5), false);
  // The chosen maxima stay well inside PostgreSQL int4 (2,147,483,647).
  assert.ok(MAX_AMOUNT_CENTS < 2_147_483_647);
});

test("schemas reject non-positive / out-of-range quantity and amount with typed codes", () => {
  const badQty = quickPostProductSchema.safeParse({ reservation_id: "11111111-1111-4111-8111-111111111111", product_id: "22222222-2222-4222-8222-222222222222", quantity: 0, idempotency_key: "abcdefgh12" });
  assert.equal(badQty.success, false);
  assert.equal(badQty.success ? "" : badQty.error.issues[0]?.message, "quantity_invalid");
  const bigQty = quickPostProductSchema.safeParse({ reservation_id: "11111111-1111-4111-8111-111111111111", product_id: "22222222-2222-4222-8222-222222222222", quantity: MAX_QUANTITY + 1, idempotency_key: "abcdefgh12" });
  assert.equal(bigQty.success, false);
  for (const amount of ["0", "-5,00", "99999999999999"]) {
    const bad = quickPostManualSchema.safeParse({ reservation_id: "11111111-1111-4111-8111-111111111111", revenue_code_id: "22222222-2222-4222-8222-222222222222", amount, description: "x", idempotency_key: "abcdefgh12" });
    assert.equal(bad.success, false, `amount ${amount} must reject`);
    assert.equal(bad.success ? "" : bad.error.issues[0]?.message, "amount_invalid");
  }
});

test("schemas emit stable error CODES (no language-specific strings) and require the key/description", () => {
  const bad = quickPostProductSchema.safeParse({ reservation_id: "11111111-1111-4111-8111-111111111111", product_id: "22222222-2222-4222-8222-222222222222", quantity: 1, idempotency_key: "short" });
  assert.equal(bad.success, false);
  assert.equal(bad.success ? "" : bad.error.issues[0]?.message, "idempotency_key_invalid");
  const noDesc = quickPostManualSchema.safeParse({ reservation_id: "11111111-1111-4111-8111-111111111111", revenue_code_id: "22222222-2222-4222-8222-222222222222", amount: "10,00", description: "", idempotency_key: "abcdefgh12" });
  assert.equal(noDesc.success, false);
  assert.equal(noDesc.success ? "" : noDesc.error.issues[0]?.message, "description_required");
  // Missing product / missing revenue code map to their own codes.
  const noProd = quickPostProductSchema.safeParse({ reservation_id: "11111111-1111-4111-8111-111111111111", quantity: 1, idempotency_key: "abcdefgh12" });
  assert.equal(noProd.success, false);
  assert.equal(noProd.success ? "" : noProd.error.issues[0]?.message, "product_invalid");
  // Every schema message is one of the known codes.
  const codes = new Set<string>(ALL_ERROR_CODES);
  for (const sample of [bad, noDesc, noProd]) if (!sample.success) assert.ok(codes.has(sample.error.issues[0]!.message), `unexpected message ${sample.error.issues[0]!.message}`);
});

// Error-code mapping (findings 3/5).
test("RPC errors map to typed codes without echoing raw text", () => {
  assert.equal(mapRpcErrorToQuickPostingCode("folio_idempotency_conflict (PT409)"), "idempotency_conflict");
  assert.equal(mapRpcErrorToQuickPostingCode("folio_locked PT423"), "folio_locked");
  assert.equal(mapRpcErrorToQuickPostingCode("financial_transaction_forbidden 42501"), "permission_denied");
  assert.equal(mapRpcErrorToQuickPostingCode("relation secret does not exist"), "failed");
  assert.equal(asQuickPostingErrorCode("revenue_code_unavailable"), "revenue_code_unavailable");
  assert.equal(asQuickPostingErrorCode("not a code"), "failed");
  assert.equal(asQuickPostingErrorCode(undefined), "failed");
});

// 9/10. Idempotency: replay vs conflict, keyed by the operation key (registry).
test("parseFolioRpcResult surfaces an idempotent replay vs a new creation", () => {
  assert.deepEqual(parseFolioRpcResult({ folio_entry_id: "fe-1", amount_cents: 1800, created: true, idempotent_replay: false }), {
    folioEntryId: "fe-1", created: true, idempotentReplay: false, amountCents: 1800,
  });
  const replay = parseFolioRpcResult({ folio_entry_id: "fe-1", created: true, idempotent_replay: true });
  assert.ok(replay);
  assert.equal(replay!.idempotentReplay, true);
  assert.equal(replay!.folioEntryId, "fe-1");
  assert.equal(parseFolioRpcResult(null), null);
  assert.equal(parseFolioRpcResult({}), null);
});

test("the client mints one stable idempotency key per attempt, retires it on success/edit", () => {
  const client = readFileSync("components/pos/quick-posting.tsx", "utf8");
  assert.ok(/idemToken\s*=\s*useRef/.test(client), "token held in a ref");
  assert.ok(/idemToken\.current\s*\?\?=\s*crypto\.randomUUID\(\)/.test(client), "minted once, reused on retry");
  assert.ok(/resetToken/.test(client), "token retired on success / edited posting");
  assert.ok(/disabled=\{!canSubmit\}/.test(client), "submit disabled unless canSubmit");
  assert.ok(/if \(pending\) return/.test(client), "re-entrancy guard on submit");
});

// Finding 3: external_ref is NOT the replay identity — the product action passes null.
test("the product action passes external_ref: null and forwards ONLY the stable idempotency key", () => {
  const action = readFileSync("server/actions/quick-posting.ts", "utf8");
  assert.ok(/p_external_ref:\s*null/.test(action), "external_ref is null (not a dedup identity)");
  assert.ok(/p_idempotency_key:\s*parsed\.data\.idempotency_key/.test(action), "idempotency key forwarded unchanged");
  assert.ok(!/crypto\.randomUUID\(\)/.test(action), "the action never mints a key itself");
  assert.ok(!/p_external_ref:\s*parsed\.data\.idempotency_key/.test(action), "the key is NOT reused as external_ref");
});

// Finding 1: server-side revenue-code + product eligibility.
test("the server action re-scopes ids and enforces active + posts_to_folio server-side", () => {
  const action = readFileSync("server/actions/quick-posting.ts", "utf8");
  assert.ok(/\.eq\("hotel_id", ctx\.hotelId\)/.test(action), "ids re-scoped to the current hotel");
  assert.ok(/from\("reservations"\)[\s\S]*status, folio_locked/.test(action), "reservation status + lock reloaded");
  assert.ok(/from\("products"\)[\s\S]*is_active[\s\S]*revenue_codes\(id, is_active, posts_to_folio/.test(action), "product + linked revenue code eligibility reloaded");
  assert.ok(/from\("revenue_codes"\)[\s\S]*is_active, posts_to_folio/.test(action), "manual revenue code eligibility reloaded");
  assert.ok(/isRevenueCodePostable/.test(action), "revenue-code eligibility enforced");
  assert.ok(/"revenue_code_unavailable"/.test(action), "inactive/non-postable code rejected with a typed code");
  assert.ok(/isAmountCentsInRange/.test(action), "resolved product total overflow-guarded");
  assert.ok(/p_hotel_id: ctx\.hotelId/.test(action), "hotel id forwarded to the RPC");
});

// 11/12. Secure RPCs, no direct folio insert.
test("Quick Posting uses the secure financial RPCs (no direct folio insert)", () => {
  const action = readFileSync("server/actions/quick-posting.ts", "utf8");
  assert.ok(/rpc\("create_product_folio_charge"/.test(action), "product mode calls create_product_folio_charge");
  assert.ok(/rpc\("create_folio_charge"/.test(action), "manual mode calls create_folio_charge");
  assert.ok(!/from\("folio_entries"[\s\S]*insert/.test(action), "never inserts folio_entries directly");
});

// Finding 5: the client resolves typed codes to the viewer's language.
test("the client maps typed error codes to the localized dictionary and has no product note field", () => {
  const client = readFileSync("components/pos/quick-posting.tsx", "utf8");
  assert.ok(/s\.errors\[result\.code\]/.test(client), "code → localized message");
  assert.ok(!/name=.note|setNote|descriptionOptional/.test(client), "no product-mode note field");
});

// 13. /bar-pos behaviour is unchanged.
test("/bar-pos operational terminal is not functionally changed", () => {
  const barPage = readFileSync("app/(pos)/bar-pos/page.tsx", "utf8");
  assert.ok(/bar-pos-app|BarPosApp/i.test(barPage), "bar-pos still mounts its terminal app");
  const posActions = readFileSync("server/actions/pos.ts", "utf8");
  for (const fn of ["quickOpenPosCheck", "quickSettlePosCheck", "settle_pos_check_room_charge"]) {
    assert.ok(posActions.includes(fn), `${fn} still present for the bar terminal`);
  }
});

// 14. TR/DE/EN nav labels + full Quick Posting error dictionary.
test("TR/DE/EN navigation labels exist and are not mixed-language", () => {
  const i18n = readFileSync("lib/i18n.ts", "utf8");
  // TR reads "Hızlı Folyo İşlemi" since the PMS vocabulary normalization; the
  // guard is that all three languages carry their OWN label, not that the
  // wording never changes.
  assert.ok(i18n.includes('pos: "Hızlı Folyo İşlemi"') && i18n.includes('pos: "Schnellbuchung"') && i18n.includes('pos: "Quick Posting"'));
  assert.ok(i18n.includes('barPos: "Bar POS"') && i18n.includes('barPos: "Bar-POS"'));
  assert.ok(!i18n.includes('pos: "Kasse / POS"') && !i18n.includes('pos: "Satış / POS"'));
});

test("every Quick Posting error code has a non-empty TR/DE/EN message", () => {
  for (const lang of ["tr", "de", "en"] as const) {
    const s = getQuickPostingStrings(lang);
    for (const code of ALL_ERROR_CODES) {
      assert.ok(s.errors[code] && s.errors[code].length > 0, `${lang}.errors.${code} missing`);
    }
  }
});

// 15. Removed /pos dashboard/admin sections; POS Definitions moved + role-gated.
test("the /pos page renders only Quick Posting; POS admin lives in role-gated Settings", () => {
  const page = readFileSync("app/(app)/pos/page.tsx", "utf8");
  assert.ok(/QuickPosting/.test(page));
  assert.ok(!/todaySales|byMethod|settledMethods/.test(page), "no daily POS totals");
  assert.ok(!/openPosCheckAction|open checks|pos_checks/i.test(page), "no open-check workflow");
  assert.ok(!/createPosOutletAction|createPosTableAction/.test(page), "no outlet/table admin on /pos");
  const settings = readFileSync("app/(app)/settings/page.tsx", "utf8");
  assert.ok(/pos-definitions/.test(settings) && /PosDefinitions/.test(settings));
  assert.ok(/canManagePos\s*=\s*membership\?\.role === "owner" \|\| membership\?\.role === "manager"/.test(settings), "settings reads owner/manager");
  assert.ok(/canManage=\{canManagePos\}/.test(settings), "canManage passed to POS Definitions");
  assert.ok(/if\(!canManage\)\{return/.test(settings), "read-only branch for non-managers");
});

// Finding 4: server actions + RLS enforce owner/manager writes.
test("POS Definitions write actions enforce owner/manager server-side, backed by RLS", () => {
  const pos = readFileSync("server/actions/pos.ts", "utf8");
  assert.ok(/requireOutletManager/.test(pos) && /\["owner", "manager"\]\.includes\(membership\.role\)/.test(pos), "outlet actions gate owner/manager");
  const md = readFileSync("server/actions/master-data.ts", "utf8");
  assert.ok(/requireTableManager/.test(md) && /\["owner", "manager"\]\.includes\(membership\.role\)/.test(md), "table actions gate owner/manager");
  const migration = readFileSync("supabase/migrations/20260722120000_pos_definitions_admin_rls.sql", "utf8");
  for (const table of ["pos_outlets", "pos_tables"]) {
    assert.ok(new RegExp(`for select using \\(public.is_hotel_member\\(hotel_id\\)\\)`).test(migration), "members may SELECT");
    assert.ok(migration.includes(table), `${table} policies present`);
  }
  assert.ok(/has_hotel_role\(hotel_id, array\['owner','manager'\]\)/.test(migration), "writes gated to owner/manager");
  assert.ok(/for insert/.test(migration) && /for update/.test(migration) && /for delete/.test(migration), "split INSERT/UPDATE/DELETE policies");
});

// Search matcher + tax preview helpers.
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
  assert.equal(taxPortionCents(1200, 20), 200);
  assert.equal(taxPortionCents(1000, 0), 0);
  assert.equal(taxPortionCents(0, 20), 0);
});
