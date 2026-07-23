// Atomic COMPLETE-BASKET Bar POS save — unit + source-invariant checks.
//
// These do NOT prove database behaviour (atomic rollback across catalog + manual
// + notes, RPC manual-line role gating, registry idempotency bound to the whole
// basket, RLS). That lives in the DB-gated tests/pos-atomic-basket-db.test.ts
// (skipped without PostgreSQL). Here we prove: the Zod schema emits stable typed
// CODES, the raw→code error map covers every RPC marker, every code has TR/DE/EN,
// and the server/client/migration/capability wiring holds the design invariants
// (single transaction, no automatic legacy fallback, real note storage, manual
// tax only from a configured tax-rate id).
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
  "manual_permission_denied",
  "manual_malformed",
  "manual_price_invalid",
  "manual_tax_rate_invalid",
  "manual_department_invalid",
  "manual_revenue_code_invalid",
  "permission_denied",
  "idempotency_conflict",
  "idempotency_key_invalid",
  "mixed_basket_requires_update",
  "atomic_unavailable",
  "failed",
];

// ── Schema: discriminated basket lines, typed CODES ───────────────────────────
test("schema accepts catalog + manual + note lines and normalizes optional ids", () => {
  const parsed = savePosBasketSchema.safeParse({
    check_id: UUID_A,
    lines: [
      { kind: "catalog", product_id: UUID_B, quantity: 2, note: "  no ice  " },
      { kind: "manual", description: "Chef special", quantity: 1, unit_price_gross_cents: 1500, tax_rate_id: UUID_C, department_id: "", revenue_code_id: "" },
      { kind: "note", description: "Table wants it fast" },
    ],
    idempotency_key: KEY,
  });
  assert.ok(parsed.success, parsed.success ? "" : JSON.stringify(parsed.error.issues));
  const [catalog, manual, note] = parsed.data.lines;
  assert.equal(catalog.kind, "catalog");
  assert.equal(manual.kind, "manual");
  assert.equal(note.kind, "note");
  // Empty optional ids collapse to undefined (never an empty-string uuid).
  if (manual.kind === "manual") {
    assert.equal(manual.tax_rate_id, UUID_C);
    assert.equal(manual.department_id, undefined);
    assert.equal(manual.revenue_code_id, undefined);
  }
});

test("schema rejects with stable codes across catalog / manual / note / shape / key", () => {
  const cases: [unknown, BasketErrorCode][] = [
    [{ check_id: "nope", lines: [{ kind: "catalog", product_id: UUID_B, quantity: 1 }], idempotency_key: KEY }, "check_invalid"],
    [{ check_id: UUID_A, lines: [{ kind: "catalog", product_id: "nope", quantity: 1 }], idempotency_key: KEY }, "product_invalid"],
    [{ check_id: UUID_A, lines: [{ kind: "catalog", product_id: UUID_B, quantity: 0 }], idempotency_key: KEY }, "quantity_invalid"],
    [{ check_id: UUID_A, lines: [{ kind: "catalog", product_id: UUID_B, quantity: 1, note: "x".repeat(301) }], idempotency_key: KEY }, "note_too_long"],
    [{ check_id: UUID_A, lines: [{ kind: "manual", description: "", quantity: 1, unit_price_gross_cents: 100 }], idempotency_key: KEY }, "manual_malformed"],
    [{ check_id: UUID_A, lines: [{ kind: "manual", description: "X", quantity: 1, unit_price_gross_cents: 0 }], idempotency_key: KEY }, "manual_price_invalid"],
    [{ check_id: UUID_A, lines: [{ kind: "manual", description: "X", quantity: 1, unit_price_gross_cents: 100, tax_rate_id: "nope" }], idempotency_key: KEY }, "manual_tax_rate_invalid"],
    [{ check_id: UUID_A, lines: [{ kind: "manual", description: "X", quantity: 1, unit_price_gross_cents: 100, department_id: "nope" }], idempotency_key: KEY }, "manual_department_invalid"],
    [{ check_id: UUID_A, lines: [{ kind: "manual", description: "X", quantity: 1, unit_price_gross_cents: 100, revenue_code_id: "nope" }], idempotency_key: KEY }, "manual_revenue_code_invalid"],
    [{ check_id: UUID_A, lines: [{ kind: "note", description: "" }], idempotency_key: KEY }, "item_malformed"],
    [{ check_id: UUID_A, lines: [{ kind: "note", description: "x".repeat(501) }], idempotency_key: KEY }, "note_too_long"],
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
  // Manual markers must win over the generic 42501/permission test.
  assert.equal(mapBasketError("pos_manual_forbidden 42501"), "manual_permission_denied");
  assert.equal(mapBasketError("pos_manual_malformed PT422"), "manual_malformed");
  assert.equal(mapBasketError("pos_manual_price_invalid PT422"), "manual_price_invalid");
  assert.equal(mapBasketError("pos_manual_tax_invalid PT403"), "manual_tax_rate_invalid");
  assert.equal(mapBasketError("pos_manual_department_invalid PT403"), "manual_department_invalid");
  assert.equal(mapBasketError("pos_manual_revenue_invalid PT403"), "manual_revenue_code_invalid");
  assert.equal(mapBasketError("pos_check_not_open PT409"), "check_not_open");
  assert.equal(mapBasketError("pos_check_invalid PT404"), "check_invalid");
  assert.equal(mapBasketError("pos_outlet_invalid PT403"), "outlet_invalid");
  assert.equal(mapBasketError("pos_basket_empty PT422"), "items_empty");
  assert.equal(mapBasketError("pos_basket_too_many PT422"), "too_many_lines");
  assert.equal(mapBasketError("pos_line_malformed PT422"), "item_malformed");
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
test("the server action calls save_pos_basket, forwards per kind, maps errors, revalidates", () => {
  const src = readFileSync("server/actions/pos.ts", "utf8");
  assert.ok(/rpc\("save_pos_basket"/.test(src), "calls the complete-basket RPC");
  assert.ok(/p_lines: lines/.test(src), "forwards the normalized basket lines");
  assert.ok(/kind: "catalog", product_id: line\.product_id, quantity: line\.quantity, note: line\.note \?\? null/.test(src), "catalog line forwards id + quantity + note only");
  assert.ok(/kind: "manual"[\s\S]*unit_price_gross_cents: line\.unit_price_gross_cents[\s\S]*tax_rate_id: line\.tax_rate_id \?\? null/.test(src), "manual line forwards price + configured tax-rate id");
  assert.ok(/kind: "note", description: line\.description/.test(src), "note line forwards description only");
  assert.ok(/mapBasketError\(error\.message/.test(src), "maps raw RPC errors to typed codes");
  assert.ok(/basketMessage\(language/.test(src), "localizes the code");
  assert.ok(/revalidatePath\("\/bar-pos"\)/.test(src), "revalidates the bar terminal");
  // Batch vs full-check totals; aliases resolve to the FULL-check totals.
  assert.ok(/batchGrossTotalCents: Number\(result\.batch_gross_total_cents/.test(src), "returns the batch total");
  assert.ok(/checkGrossTotalCents: checkGross/.test(src) && /grossTotalCents: checkGross/.test(src), "check total + alias resolve to the full-check total");
  assert.ok(/checkNote: result\.check_note == null \? null : String\(result\.check_note\)/.test(src), "surfaces the order-level check note");
  // Manual-line authority is enforced in the RPC, not merely the client.
  assert.ok(/enforced inside the RPC/.test(src), "documents server-side manual-line authority");
});

// ── Client: ONE transaction, no automatic fallback, blocks mixed when absent ──
test("the client sends the WHOLE basket in one call and never auto-falls-back", () => {
  const app = readFileSync("components/pos/bar/bar-pos-app.tsx", "utf8");
  assert.ok(/if \(data\.atomicBasket && atomicKey\)/.test(app), "complete-basket path gated on capability + key");
  assert.ok(/savePosBasket\(\{ check_id: checkId, lines, idempotency_key: atomicKey \}\)/.test(app), "one save_pos_basket call for the whole basket");
  assert.ok(/return result\.ok \? null : result\.error;/.test(app), "any basket error surfaces unchanged (no fallback)");
  assert.ok(!/atomic_unavailable[\s\S]*pushCatalogLegacy/.test(app), "no automatic atomic_unavailable → legacy fallback");
  // Capability absent → a basket needing the atomic path is BLOCKED, not partial.
  assert.ok(/const needsBasket = manualLines\.length > 0 \|\| orderNoteText !== "" \|\| catalogLines\.some/.test(app), "detects when the basket needs the atomic path");
  assert.ok(/if \(needsBasket\) return basketMessage\(data\.language, "mixed_basket_requires_update"\)/.test(app), "blocks mixed baskets with a localized update-required message");
  // Line classification: plain catalog vs manual/custom, notes → item notes.
  assert.ok(/const isPlainCatalog = \(line: CartLine\): boolean =>/.test(app), "plain-catalog classifier");
  assert.ok(/const isManualLine = \(line: CartLine\): boolean => !isPlainCatalog\(line\)/.test(app), "manual classifier is the complement");
  assert.ok(/const catalogNote = \(line: CartLine\): string =>/.test(app), "modifiers/notes become a real item note");
  assert.ok(/kind: "note", description: orderNoteText/.test(app), "order note travels as a note line — never a zero-priced sale line");
});

// ── Migration: additive, latest, all-or-nothing, server-authoritative ─────────
test("the complete-basket migration is the latest, unique, and self-contained", () => {
  const files = readdirSync("supabase/migrations").filter((f) => f.endsWith(".sql")).sort();
  const versions = files.map((f) => f.split("_")[0]);
  assert.equal(new Set(versions).size, versions.length, "no duplicate migration versions");
  assert.equal(files[files.length - 1], "20260722140000_pos_atomic_basket.sql", "basket migration is the latest");

  const sql = readFileSync("supabase/migrations/20260722140000_pos_atomic_basket.sql", "utf8");
  assert.ok(
    /create or replace function public\.save_pos_basket\(\s*p_hotel_id uuid, p_check_id uuid, p_lines jsonb, p_idempotency_key text\)/.test(sql),
    "RPC signature",
  );
  assert.ok(/security definer/.test(sql) && /set search_path to 'public', 'pg_temp'/.test(sql), "definer + fixed search_path");
  assert.ok(/has_hotel_role\(p_hotel_id, array\['owner','manager','front_office','accounting','staff'\]\)/.test(sql), "operational role gate (no housekeeping)");
  // Manual lines are OWNER/MANAGER only, enforced in the RPC before the claim.
  assert.ok(/v_is_manager\s+boolean := public\.has_hotel_role\(p_hotel_id, array\['owner','manager'\]\)/.test(sql), "manual authority = owner/manager");
  assert.ok(/v_kind = 'manual' and not v_is_manager then raise exception 'pos_manual_forbidden'/.test(sql), "manual line requires management authority");
  // Idempotency: claim BEFORE the mutable check lock; fingerprint = normalized intent.
  assert.ok(sql.indexOf("pms_txn_idem_claim(p_hotel_id, 'save_pos_basket'") < sql.indexOf("for update"), "claim/replay precedes the check FOR UPDATE lock");
  assert.ok(/'lines',v_intent\)::text/.test(sql), "fingerprint built from the normalized intent");
  assert.ok(!/'lines',v_resolved\)::text/.test(sql), "fingerprint is NOT the mutable server-resolved lines");
  // Manual tax ONLY from a same-hotel active configured tax-rate id — never a client %.
  assert.ok(/tax_rates where id = \(v_elem->>'tax_rate_id'\)::uuid and hotel_id = p_hotel_id/.test(sql), "manual tax by (id, hotel)");
  assert.ok(/pos_manual_tax_invalid/.test(sql), "invalid/foreign/inactive manual tax rate rejected");
  assert.ok(!/->>'tax_rate_percent'/.test(sql), "no free-form client tax percent is ever read from the basket input");
  // Real note storage — a per-item notes column + an order-level check note; never zero-priced lines.
  assert.ok(/alter table public\.pos_check_items add column if not exists notes text/.test(sql), "adds a real per-item notes column");
  assert.ok(/pos_check_items_notes_len/.test(sql), "bounds the note length");
  assert.ok(/update public\.pos_checks set notes = left\(v_merged_note, 2000\)/.test(sql), "order-level note appends to the CHECK note");
  assert.ok(/v_check_note := case when v_check_note = ''/.test(sql), "note kind accrues into the check note, not a sale line");
  // Whole basket validated before ANY insert.
  assert.ok(sql.indexOf("Validate + resolve EVERY line") < sql.indexOf("Insert all sale lines"), "validate-all precedes insert-all");
  // Capability registered + exposed.
  assert.ok(/pos_atomic_basket/.test(sql) && /posAtomicBasket/.test(sql), "capability registered + exposed in the probe");
  assert.ok(/grant execute on function public\.save_pos_basket\(uuid, uuid, jsonb, text\) to authenticated/.test(sql), "public RPC granted to authenticated");
  assert.ok(/revoke all on function public\.save_pos_basket\(uuid, uuid, jsonb, text\) from public, anon, service_role/.test(sql), "helpers/service revoked");
});

// ── Capability model + page wiring ────────────────────────────────────────────
test("the capability model registers posAtomicBasket v1 and points at the migration", () => {
  const caps = readFileSync("lib/front-office/capabilities.ts", "utf8");
  assert.ok(/posAtomicBasket: CapabilityState/.test(caps), "typed capability");
  assert.ok(/posAtomicBasket: 1/.test(caps), "required version 1");
  assert.ok(/posAtomicBasket: \["20260722140000_pos_atomic_basket\.sql"\]/.test(caps), "migration pointer");
  assert.ok(/posAtomicBasket: OFF/.test(caps), "fails closed in the fallback baseline");
});

test("the terminal bootstrap computes complete-basket readiness", () => {
  const page = readFileSync("app/(pos)/bar-pos/page.tsx", "utf8");
  assert.ok(/isCapabilityReady\(capabilities, "posAtomicBasket"\)/.test(page), "bootstrap computes readiness");
  assert.ok(/atomicBasket,/.test(page), "readiness passed into the bootstrap");
  const types = readFileSync("lib/pos/bar-types.ts", "utf8");
  assert.ok(/atomicBasket: boolean/.test(types), "bootstrap type carries the flag");
});
