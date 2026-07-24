// Atomic COMPLETE-BASKET Bar POS save — unit + source-invariant checks.
//
// These do NOT prove database behaviour (all-or-nothing rollback across catalog
// + catalog_override + manual + notes, RPC role gating, server-derived accounting
// from products/revenue-codes, registry idempotency, RLS). That lives in the
// DB-gated tests/pos-atomic-basket-db.test.ts (skipped without PostgreSQL). Here
// we prove: the Zod schema emits stable typed CODES, the raw→code error map
// covers every RPC marker, every code has TR/DE/EN, and the server/client/
// migration/capability wiring holds the design invariants (catalog_override keeps
// product identity; manual requires a revenue code; tax/department server-derived;
// pre-fingerprint validation; note-overflow validation; no automatic fallback).
import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { savePosBasketSchema } from "../lib/validations/pos";
import {
  asBasketErrorCode,
  basketMessage,
  mapBasketError,
  type BasketErrorCode,
} from "../lib/pos/atomic-basket";

const UUID_A = "11111111-1111-4111-8111-111111111111";
const UUID_B = "22222222-2222-4222-8222-222222222222";
const UUID_C = "33333333-3333-4333-8333-333333333333";
const KEY = "abcdefgh1234";

const ALL_CODES: BasketErrorCode[] = [
  "check_invalid",
  "check_not_open",
  "outlet_invalid",
  "items_empty",
  "too_many_lines",
  "item_malformed",
  "product_invalid",
  "product_inactive",
  "product_zero_price",
  "revenue_code_unavailable",
  "department_invalid",
  "tax_rate_invalid",
  "quantity_invalid",
  "amount_overflow",
  "note_too_long",
  "check_note_too_long",
  "override_price_invalid",
  "manual_permission_denied",
  "manual_malformed",
  "manual_price_invalid",
  "manual_revenue_required",
  "manual_tax_rate_invalid",
  "manual_department_invalid",
  "manual_revenue_code_invalid",
  "permission_denied",
  "idempotency_conflict",
  "idempotency_key_invalid",
  "mixed_basket_requires_update",
  "demo_not_postable",
  "atomic_unavailable",
  "failed",
];

// ── Schema: discriminated basket lines, typed CODES ───────────────────────────
test("schema accepts catalog + catalog_override + manual + note lines", () => {
  const parsed = savePosBasketSchema.safeParse({
    check_id: UUID_A,
    lines: [
      { kind: "catalog", product_id: UUID_B, quantity: 2, note: "  no ice  " },
      { kind: "catalog_override", product_id: UUID_B, quantity: 1, unit_price_gross_cents: 500 },
      { kind: "manual", description: "Chef special", quantity: 1, unit_price_gross_cents: 1500, revenue_code_id: UUID_C },
      { kind: "note", description: "Table wants it fast" },
    ],
    idempotency_key: KEY,
  });
  assert.ok(parsed.success, parsed.success ? "" : JSON.stringify(parsed.error.issues));
  const kinds = parsed.data.lines.map((l) => l.kind);
  assert.deepEqual(kinds, ["catalog", "catalog_override", "manual", "note"]);
  const manual = parsed.data.lines[2];
  assert.equal(manual.kind, "manual");
  if (manual.kind === "manual") assert.equal(manual.revenue_code_id, UUID_C);
});

test("schema rejects with stable codes across every kind + shape + key", () => {
  const cases: [unknown, BasketErrorCode][] = [
    [{ check_id: "nope", lines: [{ kind: "catalog", product_id: UUID_B, quantity: 1 }], idempotency_key: KEY }, "check_invalid"],
    [{ check_id: UUID_A, lines: [{ kind: "catalog", product_id: "nope", quantity: 1 }], idempotency_key: KEY }, "product_invalid"],
    [{ check_id: UUID_A, lines: [{ kind: "catalog", product_id: UUID_B, quantity: 0 }], idempotency_key: KEY }, "quantity_invalid"],
    [{ check_id: UUID_A, lines: [{ kind: "catalog", product_id: UUID_B, quantity: 1, note: "x".repeat(301) }], idempotency_key: KEY }, "note_too_long"],
    // catalog_override: bad price
    [{ check_id: UUID_A, lines: [{ kind: "catalog_override", product_id: UUID_B, quantity: 1, unit_price_gross_cents: 0 }], idempotency_key: KEY }, "override_price_invalid"],
    [{ check_id: UUID_A, lines: [{ kind: "catalog_override", product_id: UUID_B, quantity: 1, unit_price_gross_cents: 1.5 }], idempotency_key: KEY }, "override_price_invalid"],
    // manual: missing revenue code / bad fields
    [{ check_id: UUID_A, lines: [{ kind: "manual", description: "X", quantity: 1, unit_price_gross_cents: 100 }], idempotency_key: KEY }, "manual_revenue_required"],
    [{ check_id: UUID_A, lines: [{ kind: "manual", description: "X", quantity: 1, unit_price_gross_cents: 100, revenue_code_id: "nope" }], idempotency_key: KEY }, "manual_revenue_code_invalid"],
    [{ check_id: UUID_A, lines: [{ kind: "manual", description: "", quantity: 1, unit_price_gross_cents: 100, revenue_code_id: UUID_C }], idempotency_key: KEY }, "manual_malformed"],
    [{ check_id: UUID_A, lines: [{ kind: "manual", description: "X", quantity: 1, unit_price_gross_cents: 0, revenue_code_id: UUID_C }], idempotency_key: KEY }, "manual_price_invalid"],
    // note
    [{ check_id: UUID_A, lines: [{ kind: "note", description: "" }], idempotency_key: KEY }, "item_malformed"],
    [{ check_id: UUID_A, lines: [{ kind: "note", description: "x".repeat(501) }], idempotency_key: KEY }, "note_too_long"],
    // basket shape + key
    [{ check_id: UUID_A, lines: [], idempotency_key: KEY }, "items_empty"],
    [{ check_id: UUID_A, lines: Array.from({ length: 201 }, () => ({ kind: "catalog", product_id: UUID_B, quantity: 1 })), idempotency_key: KEY }, "too_many_lines"],
    [{ check_id: UUID_A, lines: [{ kind: "catalog", product_id: UUID_B, quantity: 1 }], idempotency_key: "short" }, "idempotency_key_invalid"],
  ];
  const codes = new Set<string>(ALL_CODES);
  for (const [input, code] of cases) {
    const parsed = savePosBasketSchema.safeParse(input);
    assert.equal(parsed.success, false, `${code} must reject`);
    const msg = parsed.success ? "" : parsed.error.issues[0]?.message;
    assert.ok(codes.has(msg ?? ""), `message ${msg} must be a known code`);
    assert.equal(asBasketErrorCode(msg), code, `expected ${code}, got ${msg}`);
  }
});

test("schema rejects an unknown line kind", () => {
  const parsed = savePosBasketSchema.safeParse({
    check_id: UUID_A,
    lines: [{ kind: "coupon", product_id: UUID_B, quantity: 1 }],
    idempotency_key: KEY,
  });
  assert.equal(parsed.success, false, "an unknown discriminant must reject");
});

// ── Error-code mapping (raw RPC text → typed code, no echo) ───────────────────
test("mapBasketError maps every RPC marker to a typed code without echoing raw text", () => {
  // Manual/override markers must win over the generic 42501/permission test.
  assert.equal(mapBasketError("pos_manual_forbidden 42501"), "manual_permission_denied");
  assert.equal(mapBasketError("pos_manual_malformed PT422"), "manual_malformed");
  assert.equal(mapBasketError("pos_manual_price_invalid PT422"), "manual_price_invalid");
  assert.equal(mapBasketError("pos_manual_revenue_required PT422"), "manual_revenue_required");
  assert.equal(mapBasketError("pos_manual_revenue_invalid PT403"), "manual_revenue_code_invalid");
  assert.equal(mapBasketError("pos_manual_tax_invalid PT403"), "manual_tax_rate_invalid");
  assert.equal(mapBasketError("pos_manual_department_invalid PT403"), "manual_department_invalid");
  assert.equal(mapBasketError("pos_override_price_invalid PT422"), "override_price_invalid");
  assert.equal(mapBasketError("pos_check_not_open PT409"), "check_not_open");
  assert.equal(mapBasketError("pos_check_invalid PT404"), "check_invalid");
  assert.equal(mapBasketError("pos_outlet_invalid PT403"), "outlet_invalid");
  assert.equal(mapBasketError("pos_basket_empty PT422"), "items_empty");
  assert.equal(mapBasketError("pos_basket_too_many PT422"), "too_many_lines");
  assert.equal(mapBasketError("pos_line_malformed PT422"), "item_malformed");
  // check-note overflow must NOT collide with the item note-too-long code.
  assert.equal(mapBasketError("pos_check_note_too_long PT422"), "check_note_too_long");
  assert.equal(mapBasketError("pos_note_too_long PT422"), "note_too_long");
  assert.equal(mapBasketError("pos_product_invalid PT403"), "product_invalid");
  assert.equal(mapBasketError("pos_product_inactive PT422"), "product_inactive");
  assert.equal(mapBasketError("pos_product_zero_price PT422"), "product_zero_price");
  assert.equal(mapBasketError("pos_revenue_code_unavailable PT422"), "revenue_code_unavailable");
  assert.equal(mapBasketError("pos_department_invalid PT403"), "department_invalid");
  assert.equal(mapBasketError("pos_tax_rate_invalid PT403"), "tax_rate_invalid");
  assert.equal(mapBasketError("pos_quantity_invalid PT422"), "quantity_invalid");
  assert.equal(mapBasketError("pos_amount_overflow PT422"), "amount_overflow");
  assert.equal(mapBasketError("folio_idempotency_conflict PT409"), "idempotency_conflict");
  assert.equal(mapBasketError("folio_idempotency_key_required PT400"), "idempotency_key_invalid");
  assert.equal(mapBasketError("financial_transaction_forbidden 42501"), "permission_denied");
  assert.equal(mapBasketError("could not find the function public.save_pos_basket in the schema cache"), "atomic_unavailable");
  assert.equal(mapBasketError("something totally unknown"), "failed");
  assert.equal(asBasketErrorCode("not a code"), "failed");
});

test("every basket code has a non-empty TR/DE/EN message", () => {
  for (const lang of ["tr", "de", "en"] as const) {
    for (const code of ALL_CODES) {
      assert.ok(basketMessage(lang, code).length > 0, `${lang}.${code} missing`);
    }
  }
});

// ── Server action: single RPC, per-kind forwarding, error mapping, totals ─────
test("the server action calls save_pos_basket and forwards each kind correctly", () => {
  const src = readFileSync("server/actions/pos.ts", "utf8");
  assert.ok(/rpc\("save_pos_basket"/.test(src), "calls the complete-basket RPC");
  assert.ok(/p_lines: lines/.test(src), "forwards the normalized basket lines");
  assert.ok(/kind: "catalog", product_id: line\.product_id, quantity: line\.quantity, note: line\.note \?\? null/.test(src), "catalog line forwards id + quantity + note only");
  assert.ok(/kind: "catalog_override"[\s\S]*unit_price_gross_cents: line\.unit_price_gross_cents/.test(src), "catalog_override forwards only an overridden price");
  assert.ok(/kind: "manual"[\s\S]*revenue_code_id: line\.revenue_code_id/.test(src), "manual line forwards its chosen revenue code");
  // The manual FORWARD block must not forward a client tax/department any more.
  const manualBlock = src.match(/kind: "manual",[\s\S]*?\};/)?.[0] ?? "";
  assert.ok(manualBlock.length > 0, "manual forward block found");
  assert.ok(!/tax_rate_id/.test(manualBlock), "manual line no longer forwards a client tax_rate_id");
  assert.ok(!/department_id/.test(manualBlock), "manual line no longer forwards a client department_id");
  assert.ok(/mapBasketError\(error\.message/.test(src), "maps raw RPC errors to typed codes");
  assert.ok(/basketMessage\(language/.test(src), "localizes the code");
  assert.ok(/revalidatePath\("\/bar-pos"\)/.test(src), "revalidates the bar terminal");
  assert.ok(/checkNote: result\.check_note == null \? null : String\(result\.check_note\)/.test(src), "surfaces the order-level check note");
});

// ── Client: routing, demo block, no automatic fallback, manual dialog gate ────
test("the client routes price overrides to catalog_override and blocks demo", () => {
  const app = readFileSync("components/pos/bar/bar-pos-app.tsx", "utf8");
  // Classification.
  assert.ok(/const isManualLine = \(line: CartLine\): boolean => line\.manual != null/.test(app), "manual = arbitrary line with a revenue code");
  assert.ok(/const isDemoLine = \(line: CartLine\): boolean => !isManualLine\(line\) && line\.product\.demo/.test(app), "demo classifier");
  assert.ok(/const isCatalogOverride = \(line: CartLine\): boolean =>[\s\S]*unitPriceCents !== line\.product\.priceCents/.test(app), "real product with a changed price is a catalog_override");
  // Demo is blocked, not silently posted as a tax-free line.
  assert.ok(/if \(cart\.some\(isDemoLine\)\) return basketMessage\(data\.language, "demo_not_postable"\)/.test(app), "demo products are blocked");
  // Basket routing.
  assert.ok(/kind: "catalog_override", product_id: line\.product\.id, quantity: line\.quantity, unit_price_gross_cents: line\.unitPriceCents/.test(app), "override sends product identity + overridden price");
  assert.ok(/kind: "manual"[\s\S]*revenue_code_id: line\.manual!\.revenueCodeId/.test(app), "manual sends the chosen revenue code");
  // No automatic legacy fallback remains.
  assert.ok(!/atomic_unavailable[\s\S]*pushCatalogLegacy/.test(app), "no automatic atomic_unavailable → legacy fallback");
  assert.ok(/return result\.ok \? null : result\.error;/.test(app), "basket error surfaces unchanged");
  // Capability-absent block still covers overrides + manual + notes.
  assert.ok(/const needsBasket =\s*\n?\s*overrideLines\.length > 0 \|\| manualLines\.length > 0/.test(app), "override/manual/notes need the atomic path when the capability is absent");
});

test("the manual dialog is owner/manager-gated with a revenue-code selector", () => {
  const app = readFileSync("components/pos/bar/bar-pos-app.tsx", "utf8");
  assert.ok(/manualOpen && data\.staff\.canPostManual/.test(app), "manual dialog only renders for owner/manager");
  assert.ok(/data\.staff\.canPostManual \? \(/.test(app), "manual trigger only shows for owner/manager");
  assert.ok(/addManualLine/.test(app), "manual line adder wired");
  const modal = readFileSync("components/pos/bar/manual-line-modal.tsx", "utf8");
  assert.ok(/revenueCodes\.map/.test(modal), "revenue-code selector lists codes");
  assert.ok(/s\.manual\.noRevenueCodes/.test(modal), "guards the no-revenue-codes case");
  const page = readFileSync("app/(pos)/bar-pos/page.tsx", "utf8");
  assert.ok(/is_active", true\)\s*\.eq\("posts_to_folio", true\)/.test(page), "bootstrap loads active folio-postable revenue codes");
  assert.ok(/canPostManual = \["owner", "manager"\]\.includes\(memberRole\)/.test(page), "canPostManual is owner/manager only");
});

// ── Forward correction: the corrected 4-kind model lives in a NEW migration ───
const CORRECTION_SQL = "supabase/migrations/20260723120000_pos_atomic_basket_accounting_correction.sql";

test("the corrective migration is the latest, forward-only, and self-contained", () => {
  const files = readdirSync("supabase/migrations").filter((f) => f.endsWith(".sql")).sort();
  const versions = files.map((f) => f.split("_")[0]);
  assert.equal(new Set(versions).size, versions.length, "no duplicate migration versions");
  // The correction is forward-only: it must sort strictly AFTER the original
  // basket migration it corrects. (It need not be the newest file in the repo —
  // later, unrelated additive migrations may legitimately follow it.)
  const idxOriginal = files.indexOf("20260722140000_pos_atomic_basket.sql");
  const idxCorrection = files.indexOf("20260723120000_pos_atomic_basket_accounting_correction.sql");
  assert.ok(idxOriginal >= 0 && idxCorrection > idxOriginal, "the correction applies forward-only after the original basket migration");

  // The historical 20260722140000 is UNTOUCHED by the correction — it is the
  // immutable PR#129 original (the 3-kind model, no catalog_override), and the
  // corrected 4-kind model is applied forward-only by the new migration.
  const original = readFileSync("supabase/migrations/20260722140000_pos_atomic_basket.sql", "utf8");
  assert.ok(!/catalog_override/.test(original), "the historical migration is not edited (no catalog_override)");
  assert.ok(/left\(v_merged_note, 2000\)/.test(original), "the historical migration keeps its original (truncating) note handling");
  assert.ok(/'pos_atomic_basket', 1,/.test(original), "the historical migration still registers capability v1");

  const sql = readFileSync(CORRECTION_SQL, "utf8");
  // The correction bumps the capability to v2 and requires the original first.
  assert.ok(/'pos_atomic_basket', 2,/.test(sql), "the correction registers capability v2");
  assert.ok(/save_pos_basket — apply 20260722140000 first/.test(sql), "prerequisite: the original basket migration must have run");
  assert.ok(
    /create or replace function public\.save_pos_basket\(\s*p_hotel_id uuid, p_check_id uuid, p_lines jsonb, p_idempotency_key text\)/.test(sql),
    "RPC signature",
  );
  assert.ok(/security definer/.test(sql) && /set search_path to 'public', 'pg_temp'/.test(sql), "definer + fixed search_path");
  assert.ok(/has_hotel_role\(p_hotel_id, array\['owner','manager','front_office','accounting','staff'\]\)/.test(sql), "operational role gate (no housekeeping)");
  // Four line kinds incl. catalog_override.
  assert.ok(/v_kind not in \('catalog','catalog_override','manual','note'\)/.test(sql), "the four line kinds are recognised");
  // Override + manual authority = owner/manager, enforced BEFORE the claim.
  assert.ok(/v_is_manager\s+boolean := public\.has_hotel_role\(p_hotel_id, array\['owner','manager'\]\)/.test(sql), "override/manual authority = owner/manager");
  assert.ok(/if not v_is_manager then raise exception 'pos_manual_forbidden'/.test(sql), "privileged kinds require management authority");
  // Structural validation precedes the fingerprint (no raw casts escape).
  assert.ok(sql.indexOf("STRUCTURAL validation") < sql.indexOf("Normalize the COMPLETE basket intent"), "field validation runs before normalization");
  assert.ok(sql.indexOf("Normalize the COMPLETE basket intent") < sql.indexOf("pms_txn_idem_claim(p_hotel_id, 'save_pos_basket'"), "fingerprint built before the claim");
  assert.ok(sql.indexOf("pms_txn_idem_claim(p_hotel_id, 'save_pos_basket'") < sql.indexOf("for update"), "claim/replay precedes the check FOR UPDATE lock");
  assert.ok(/'lines',v_intent\)::text/.test(sql), "fingerprint built from the normalized intent");
  // catalog_override overrides ONLY the unit price; product identity retained.
  assert.ok(/v_unit := \(v_elem->>'unit_price_gross_cents'\)::integer;  -- override/.test(sql), "override uses the client price");
  assert.ok(/v_out_product := v_prod\.id;  -- product identity retained for catalog \+ override/.test(sql), "override retains the product id");
  // Manual is routed by a REQUIRED revenue code; tax/department derived from it.
  assert.ok(/pos_manual_revenue_required/.test(sql), "manual requires a revenue code");
  assert.ok(/Routing is by the SELECTED revenue code \(required\)\. No client tax %\./.test(sql), "manual tax comes from the revenue code, never a client %");
  assert.ok(!/->>'tax_rate_percent'/.test(sql), "no free-form client tax percent is ever read");
  assert.ok(!/->>'tax_rate_id'/.test(sql), "a manual line never reads a client tax_rate_id");
  // Note storage + overflow validated before write (no truncation).
  assert.ok(/alter table public\.pos_check_items add column if not exists notes text/.test(sql), "adds a real per-item notes column");
  assert.ok(/pos_check_note_too_long/.test(sql), "combined check note is length-validated");
  assert.ok(!/left\(v_merged_note, 2000\)/.test(sql), "no silent truncation of the check note");
  assert.ok(sql.indexOf("pos_check_note_too_long") < sql.indexOf("Insert all sale lines"), "note overflow rejected before any insert");
  // Whole basket validated before ANY insert.
  assert.ok(sql.indexOf("Resolve EVERY line") < sql.indexOf("Insert all sale lines"), "resolve-all precedes insert-all");
  // Capability bumped to v2 (the probe/exposure stay in the original migration).
  assert.ok(/pos_atomic_basket/.test(sql), "capability re-registered by the correction");
  assert.ok(/grant execute on function public\.save_pos_basket\(uuid, uuid, jsonb, text\) to authenticated/.test(sql), "public RPC granted to authenticated");
});

// ── Capability model + page wiring ────────────────────────────────────────────
test("the capability model requires posAtomicBasket v2 and lists both migrations", () => {
  const caps = readFileSync("lib/front-office/capabilities.ts", "utf8");
  assert.ok(/posAtomicBasket: CapabilityState/.test(caps), "typed capability");
  // v2 = the corrected accounting model; a buggy-v1 environment fails closed.
  assert.ok(/posAtomicBasket: 2/.test(caps), "required version 2");
  assert.ok(/"20260722140000_pos_atomic_basket\.sql"/.test(caps) && /"20260723120000_pos_atomic_basket_accounting_correction\.sql"/.test(caps), "both migrations listed (v1 install + v2 correction)");
  assert.ok(/posAtomicBasket: OFF/.test(caps), "fails closed in the fallback baseline");
});

test("the terminal bootstrap computes complete-basket readiness + manual routing data", () => {
  const page = readFileSync("app/(pos)/bar-pos/page.tsx", "utf8");
  assert.ok(/isCapabilityReady\(capabilities, "posAtomicBasket"\)/.test(page), "bootstrap computes readiness");
  assert.ok(/atomicBasket,/.test(page), "readiness passed into the bootstrap");
  assert.ok(/revenueCodes,/.test(page), "revenue codes passed into the bootstrap");
  const types = readFileSync("lib/pos/bar-types.ts", "utf8");
  assert.ok(/atomicBasket: boolean/.test(types), "bootstrap type carries the flag");
  assert.ok(/canPostManual: boolean/.test(types), "staff carries the manual-post permission");
  assert.ok(/revenueCodes: BarPosRevenueCode\[\]/.test(types), "bootstrap carries revenue codes");
});
