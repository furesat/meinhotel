import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describeDbError } from "../server/actions/helpers";

const root = resolve(import.meta.dirname, "..");
const source = (path: string) => readFileSync(resolve(root, path), "utf8");

test("database constraint errors are localized", () => {
  const foreignKey = { code: "23503", message: "violates foreign key constraint secret_fk" };
  const duplicate = { code: "23505", message: "duplicate key violates unique constraint secret_unique" };

  assert.match(describeDbError(foreignKey, undefined, "de"), /Datensatz/);
  assert.match(describeDbError(foreignKey, undefined, "tr"), /kayıt/);
  assert.match(describeDbError(foreignKey, undefined, "en"), /record/i);
  assert.match(describeDbError(duplicate, undefined, "de"), /bereits vorhanden/);
  assert.match(describeDbError(duplicate, undefined, "tr"), /zaten mevcut/);
  assert.match(describeDbError(duplicate, undefined, "en"), /already exists/);
});

test("unknown database errors never echo raw text", () => {
  const raw = 'ERROR: relation "private_guests" does not exist; SELECT secret FROM auth.users';
  for (const locale of ["de", "tr", "en"] as const) {
    const safe = describeDbError({ code: "XX000", message: raw }, undefined, locale);
    assert.ok(!safe.includes("private_guests"));
    assert.ok(!safe.includes("auth.users"));
  }
});

test("room and housekeeping actions resolve active language for user-facing failures", () => {
  for (const path of ["server/actions/rooms.ts", "server/actions/housekeeping.ts"]) {
    const text = source(path);
    assert.match(text, /await getAppLanguage\(\)/, `${path} must resolve app language`);
    assert.match(text, /toSafeErrorMessage\([^\n]+, lang\)/, `${path} must localize typed DB errors`);
  }
  const rooms = source("server/actions/rooms.ts");
  assert.match(rooms, /describeDbError\([^\n]+, lang\)/);
  assert.doesNotMatch(rooms, /actionError\([^\n]+error\.message/);
});
