import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

test("app shell sidebar groups use localized section labels", () => {
  const source = readFileSync("components/app-shell.tsx", "utf8");

  assert.match(source, /const sections = \[/);
  assert.match(source, /nav\.sections\.operations/);
  assert.match(source, /nav\.sections\.frontOffice/);
  assert.match(source, /nav\.sections\.finance/);
  assert.match(source, /nav\.sections\.management/);
  assert.doesNotMatch(
    source,
    /const sections = \["Operasyon", "Ön Büro", "Finans \/ POS", "Yönetim"\]/,
  );
});
