// Part A7: the commercial-pricing docs must not drift from the code. These are
// machine-checked facts (filenames, removed column aliases, shipped state), not
// prose review — a rename or a re-introduced alias fails here.

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

const DATA_MAP = readFileSync("docs/commercial-pricing-data-map.md", "utf8");
const ACCEPTANCE = readFileSync("docs/commercial-pricing-acceptance.md", "utf8");
const CONTINUATION = readFileSync(".ai/CONTINUATION.md", "utf8");
const MIGRATIONS = readdirSync("supabase/migrations").filter((f) => f.endsWith(".sql"));
const COMMERCIAL_MIGRATION = "20260724120000_commercial_pricing_core.sql";

test("the commercial migration filename referenced in docs actually exists", () => {
  assert.ok(MIGRATIONS.includes(COMMERCIAL_MIGRATION), "migration file present in the repo");
  // The data map documents THIS migration permanently. (.ai/CONTINUATION.md is a
  // rolling snapshot of the change in flight, so it is only held to the generic
  // "never name a migration that does not exist" rule below.)
  assert.match(DATA_MAP, new RegExp(COMMERCIAL_MIGRATION.replace(/\./g, "\\.")), "data map names the real migration file");
});

test("docs never reference a migration filename that does not exist", () => {
  const referenced = new Set<string>();
  for (const doc of [DATA_MAP, ACCEPTANCE, CONTINUATION]) {
    for (const m of doc.matchAll(/\b(\d{12,14}_[a-z0-9_]+\.sql)\b/g)) referenced.add(m[1]);
  }
  for (const file of referenced) {
    assert.ok(MIGRATIONS.includes(file), `docs reference a missing migration: ${file}`);
  }
});

test("docs do not advertise the removed duplicate rate_plans aliases", () => {
  // The canonical columns are is_refundable / board_type_id / rate_type_id.
  // A doc line that lists the removed aliases as rate_plans columns is drift.
  const addedColumnsBlock = DATA_MAP.slice(
    DATA_MAP.indexOf("### `rate_plans` (added columns)"),
    DATA_MAP.indexOf("### `rate_plan_agencies`"),
  );
  assert.ok(addedColumnsBlock.length > 0, "the added-columns block is present");
  for (const alias of ["`refundable`", "`default_board_type_id`", "`default_rate_type_id`"]) {
    assert.ok(!addedColumnsBlock.includes(alias), `data map still lists the removed alias ${alias}`);
  }
  assert.match(DATA_MAP, /is_refundable/, "data map names the canonical refundable column");
});

test("the removed aliases are absent from the migration itself", () => {
  const sql = readFileSync(`supabase/migrations/${COMMERCIAL_MIGRATION}`, "utf8");
  assert.doesNotMatch(sql, /add column if not exists refundable\b/);
  assert.doesNotMatch(sql, /add column if not exists default_board_type_id\b/);
  assert.doesNotMatch(sql, /add column if not exists default_rate_type_id\b/);
});

test("the data map describes the real multi-plan backfill behaviour", () => {
  assert.match(DATA_MAP, /backfill_default_conflict/, "data map documents the conflict audit row");
  assert.doesNotMatch(
    DATA_MAP,
    /becomes a link row \(`is_default=true, priority=100`\)/,
    "data map still claims every legacy plan becomes the default",
  );
});

test("the data map states that owner/manager RLS hardening is already included", () => {
  assert.match(DATA_MAP, /already included in this PR/i);
  assert.doesNotMatch(DATA_MAP, /marks the role-aware tightening as a follow-up/i);
});

test("the continuation snapshot keeps the shape the next session reads", () => {
  // It describes whatever change is in flight, so its CONTENT moves; what must
  // not drift is the structure the next session relies on.
  for (const key of ["st:", "phase:", "last:", "chg:", "vfy:", "next:", "avoid:"]) {
    assert.ok(CONTINUATION.includes(key), `continuation snapshot is missing the "${key}" section`);
  }
  const last = CONTINUATION.match(/^last: "([^"]+)"/m);
  assert.ok(last && last[1].trim().length > 20, "the snapshot must say what the last change actually was");
});
