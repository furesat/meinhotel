// Atomic Bar POS product-item posting — unit + source-invariant checks.
//
// These do NOT prove database behaviour (atomic rollback, RPC role gating,
// registry idempotency, RLS). That lives in the DB-gated
// tests/pos-atomic-product-items-db.test.ts (skipped without PostgreSQL).
import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { addPosProductItemsSchema } from "../lib/validations/pos";
import {
  asAtomicItemsErrorCode,
  atomicItemsMessage,
  mapAtomicItemsError,
  type AtomicItemsErrorCode,
} from "../lib/pos/atomic-product-items";

const UUID_A = "11111111-1111-4111-8111-111111111111";
const UUID_B = "22222222-2222-4222-8222-222222222222";
const KEY = "abcdefgh1234";

const ALL_CODES: AtomicItemsErrorCode[] = [
  "check_invalid",
  "check_not_open",
  "items_empty",
  "too_many_lines",
  "item_malformed",
  "product_invalid",
  "product_inactive",
  "product_zero_price",
  "revenue_code_unavailable",
  "department_invalid",
  "tax_rate_invalid",
  "outlet_invalid",
  "quantity_invalid",
  "amount_overflow",
  "permission_denied",
  "idempotency_conflict",
  "idempotency_key_invalid",
  "atomic_unavailable",
  "failed",
];

// ── Schema: client sends only identity + quantity, emits typed CODES ──────────
test("schema accepts product id + quantity only and strips any client accounting fields", () => {
  const parsed = addPosProductItemsSchema.safeParse({
    check_id: UUID_A,
    items: [{ product_id: UUID_B, quantity: 2, unit_price_gross_cents: 1, tax_rate_percent: 0, department_id: UUID_A, revenue_code_id: UUID_A, description: "x" }],
    idempotency_key: KEY,
  });
  assert.ok(parsed.success);
  assert.deepEqual(Object.keys(parsed.data.items[0]), ["product_id", "quantity"], "only product_id + quantity survive per item");
});

test("schema rejects with stable codes: bad check / product / quantity / empty / too many / key", () => {
  const cases: [unknown, AtomicItemsErrorCode][] = [
    [{ check_id: "nope", items: [{ product_id: UUID_B, quantity: 1 }], idempotency_key: KEY }, "check_invalid"],
    [{ check_id: UUID_A, items: [{ product_id: "nope", quantity: 1 }], idempotency_key: KEY }, "product_invalid"],
    [{ check_id: UUID_A, items: [{ product_id: UUID_B, quantity: 0 }], idempotency_key: KEY }, "quantity_invalid"],
    [{ check_id: UUID_A, items: [{ product_id: UUID_B, quantity: 100001 }], idempotency_key: KEY }, "quantity_invalid"],
    [{ check_id: UUID_A, items: [], idempotency_key: KEY }, "items_empty"],
    [{ check_id: UUID_A, items: Array.from({ length: 101 }, () => ({ product_id: UUID_B, quantity: 1 })), idempotency_key: KEY }, "too_many_lines"],
    [{ check_id: UUID_A, items: [{ product_id: UUID_B, quantity: 1 }], idempotency_key: "short" }, "idempotency_key_invalid"],
  ];
  const codes = new Set<string>(ALL_CODES);
  for (const [input, code] of cases) {
    const parsed = addPosProductItemsSchema.safeParse(input);
    assert.equal(parsed.success, false, `${code} must reject`);
    const msg = parsed.success ? "" : parsed.error.issues[0]?.message;
    assert.ok(codes.has(msg ?? ""), `message ${msg} must be a known code`);
    assert.equal(asAtomicItemsErrorCode(msg), code, `expected ${code}, got ${msg}`);
  }
});

// ── Error-code mapping (raw RPC text → typed code, no echo) ───────────────────
test("mapAtomicItemsError maps RPC markers to typed codes without echoing raw text", () => {
  assert.equal(mapAtomicItemsError("pos_check_not_open (PT409)"), "check_not_open");
  assert.equal(mapAtomicItemsError("pos_product_inactive PT422"), "product_inactive");
  assert.equal(mapAtomicItemsError("pos_revenue_code_unavailable"), "revenue_code_unavailable");
  assert.equal(mapAtomicItemsError("pos_department_invalid PT403"), "department_invalid");
  assert.equal(mapAtomicItemsError("pos_tax_rate_invalid PT403"), "tax_rate_invalid");
  assert.equal(mapAtomicItemsError("pos_outlet_invalid PT403"), "outlet_invalid");
  assert.equal(mapAtomicItemsError("pos_amount_overflow"), "amount_overflow");
  assert.equal(mapAtomicItemsError("financial_transaction_forbidden 42501"), "permission_denied");
  assert.equal(mapAtomicItemsError("folio_idempotency_conflict PT409"), "idempotency_conflict");
  assert.equal(mapAtomicItemsError("could not find the function public.add_pos_product_items in the schema cache"), "atomic_unavailable");
  assert.equal(mapAtomicItemsError("something totally unknown"), "failed");
  assert.equal(asAtomicItemsErrorCode("not a code"), "failed");
});

test("every atomic-items code has a non-empty TR/DE/EN message", () => {
  for (const lang of ["tr", "de", "en"] as const) {
    for (const code of ALL_CODES) {
      assert.ok(atomicItemsMessage(lang, code).length > 0, `${lang}.${code} missing`);
    }
  }
});

// ── Server action: forwards only ids + quantities, maps errors, revalidates ───
test("the server action forwards ONLY product ids + quantities and maps errors to codes", () => {
  const src = readFileSync("server/actions/pos.ts", "utf8");
  assert.ok(/rpc\("add_pos_product_items"/.test(src), "calls the atomic RPC");
  assert.ok(/p_items: parsed\.data\.items\.map\(\(item\) => \(\{ product_id: item\.product_id, quantity: item\.quantity \}\)\)/.test(src), "forwards only id + quantity");
  assert.ok(/mapAtomicItemsError\(error\.message/.test(src), "maps raw RPC errors to typed codes");
  assert.ok(/atomicItemsMessage\(language/.test(src), "localizes the code");
  assert.ok(/revalidatePath\("\/bar-pos"\)/.test(src), "revalidates the bar terminal");
  // Batch vs full-check totals contract; aliases resolve to the full-check totals.
  assert.ok(/batchGrossTotalCents: Number\(result\.batch_gross_total_cents/.test(src), "returns the batch total");
  assert.ok(/checkGrossTotalCents: checkGross/.test(src) && /grossTotalCents: checkGross/.test(src), "check total + alias resolve to the full-check total");
});

test("the client no longer auto-falls-back on atomic errors (unsafe fallback removed)", () => {
  const app = readFileSync("components/pos/bar/bar-pos-app.tsx", "utf8");
  // The old atomic_unavailable → pushCatalogLegacy AUTOMATIC fallback is gone: a
  // failed atomic call surfaces its error unchanged, never a silent double-post.
  assert.ok(!/if \(result\.code === "atomic_unavailable"\)/.test(app), "no error-triggered legacy fallback remains");
  assert.ok(/return result\.ok \? null : result\.error;/.test(app), "atomic call error surfaces unchanged");
  // pushCatalogLegacy stays, but ONLY as the EXPLICIT non-capable path chosen
  // up-front from capability flags — not after a partial write.
  assert.ok(/async function pushCatalogLegacy/.test(app), "legacy catalog helper preserved as the explicit non-capable path");
});

// ── Migration: additive, unique, precedes its successor, server-authoritative ──
test("the atomic product-items migration is unique and self-contained", () => {
  const files = readdirSync("supabase/migrations").filter((f) => f.endsWith(".sql")).sort();
  const versions = files.map((f) => f.split("_")[0]);
  assert.equal(new Set(versions).size, versions.length, "no duplicate migration versions");
  assert.ok(files.includes("20260722130000_pos_atomic_product_items.sql"), "product-items migration present");
  // The complete-basket successor is a LATER additive migration; product-items stays v1.
  assert.ok(
    files.indexOf("20260722130000_pos_atomic_product_items.sql") < files.indexOf("20260722140000_pos_atomic_basket.sql"),
    "product-items migration precedes the complete-basket successor",
  );

  const sql = readFileSync("supabase/migrations/20260722130000_pos_atomic_product_items.sql", "utf8");
  assert.ok(/create or replace function public\.add_pos_product_items\(\s*p_hotel_id uuid, p_check_id uuid, p_items jsonb, p_idempotency_key text\)/.test(sql), "RPC signature");
  assert.ok(/security definer/.test(sql) && /set search_path to 'public', 'pg_temp'/.test(sql), "definer + fixed search_path");
  assert.ok(/has_hotel_role\(p_hotel_id, array\['owner','manager','front_office','accounting','staff'\]\)/.test(sql), "operational role gate (no housekeeping)");
  assert.ok(/for update/.test(sql) && /status <> 'open'/.test(sql), "locks the check and requires open");
  assert.ok(/pms_txn_idem_claim\(p_hotel_id, 'pos_add_product_items', v_key, v_fp\)/.test(sql), "replay identity = the operation key (registry), not external_ref");
  // external_ref must not appear as an inserted column / value (prose comments aside).
  assert.ok(!/external_ref\s*[,)]/.test(sql) && !/'external_ref'/.test(sql), "external_ref is not written by this RPC");
  assert.ok(/pos_atomic_product_items/.test(sql) && /posAtomicProductItems/.test(sql), "capability registered + exposed in the probe");
  assert.ok(/grant execute on function public\.add_pos_product_items\(uuid, uuid, jsonb, text\) to authenticated/.test(sql), "only the public RPC is granted to authenticated");
  assert.ok(/revoke all on function public\.add_pos_product_items\(uuid, uuid, jsonb, text\) from public, anon, service_role/.test(sql), "helpers/service revoked");

  // Corrective hardening (this follow-up):
  // 1) idempotency claim happens BEFORE the mutable check lock.
  assert.ok(sql.indexOf("pms_txn_idem_claim") < sql.indexOf("for update"), "claim/replay precedes the check FOR UPDATE lock");
  // 2) fingerprint is the normalized INTENT (v_intent), not server-resolved lines.
  assert.ok(/'lines',v_intent\)::text/.test(sql), "fingerprint built from the normalized intent");
  assert.ok(!/'lines',v_resolved\)::text/.test(sql), "fingerprint is NOT the mutable server-resolved lines");
  // 3) outlet, tax rate and department are all fully hotel-scoped.
  assert.ok(/pos_outlets where id = v_check\.outlet_id and hotel_id = p_hotel_id/.test(sql) && /pos_outlet_invalid/.test(sql), "outlet reloaded + hotel-scoped");
  assert.ok(/tax_rates where id = v_rc\.tax_rate_id and hotel_id = p_hotel_id/.test(sql) && /pos_tax_rate_invalid/.test(sql), "tax rate by (id, hotel) — never id alone");
  assert.ok(/departments where id = v_dept and hotel_id = p_hotel_id/.test(sql) && /pos_department_invalid/.test(sql), "department hotel-scoped + active");
  // 4) batch vs full-check totals, alias resolves to the full-check total.
  assert.ok(/batch_gross_total_cents/.test(sql) && /check_gross_total_cents/.test(sql), "batch + check totals returned");
  assert.ok(/'gross_total_cents', v_check_gross/.test(sql), "alias resolves to the full-check total");
});

// ── Capability model + guarded rollout ────────────────────────────────────────
test("the capability model registers posAtomicProductItems v1 and points at the migration", () => {
  const caps = readFileSync("lib/front-office/capabilities.ts", "utf8");
  assert.ok(/posAtomicProductItems: CapabilityState/.test(caps), "typed capability");
  assert.ok(/posAtomicProductItems: 1/.test(caps), "required version 1");
  assert.ok(/posAtomicProductItems: \["20260722130000_pos_atomic_product_items\.sql"\]/.test(caps), "migration pointer");
});

test("the terminal is capability-gated: atomic batch when ready, legacy per-line otherwise", () => {
  const app = readFileSync("components/pos/bar/bar-pos-app.tsx", "utf8");
  // The catalog-only path is the non-capable branch of the complete-basket save:
  // gated on the product-items capability + key over the plain-catalog lines.
  assert.ok(/data\.atomicProductItems && atomicKey && plainCatalog\.length > 0/.test(app), "catalog-only atomic path gated on capability + key");
  assert.ok(/addPosProductItems\(\{/.test(app), "batches via the atomic action");
  assert.ok(/for \(const line of catalogLines\)[\s\S]*quickAddPosItemFromProduct/.test(app), "legacy per-line helper preserved");
  // Stable idempotency key: minted once per save, reused on retry, cleared on edit/success.
  assert.ok(/atomicKeyRef\.current\s*\?\?=\s*crypto\.randomUUID\(\)/.test(app), "one stable key per save, reused on retry");
  assert.ok(/resetAtomicKey\(\)/.test(app), "key reset on cart edit / success");
  // Basket is cleared only AFTER success (clearCart follows a null error).
  assert.ok(/const error = await pushCartLines\(resolved\.checkId, atomicKey\)[\s\S]*clearCart\(\);/.test(app), "basket cleared only after success");
  const page = readFileSync("app/(pos)/bar-pos/page.tsx", "utf8");
  assert.ok(/isCapabilityReady\(capabilities, "posAtomicProductItems"\)/.test(page), "bootstrap computes readiness");
  assert.ok(/atomicProductItems,/.test(page), "readiness passed into the bootstrap");
});
