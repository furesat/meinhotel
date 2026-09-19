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


test("room master data lives in Hotel Settings instead of the operational sidebar", () => {
  const shell = readFileSync("components/app-shell.tsx", "utf8");
  const settings = readFileSync("app/(app)/settings/page.tsx", "utf8");

  assert.doesNotMatch(shell, /href: "\/rooms",\s*label: nav\.rooms/);
  assert.doesNotMatch(shell, /href: "\/rooms\/categories",\s*label: nav\.roomCategories/);

  assert.match(settings, /s\.navGroups\.rooms, items: \["categories", "rooms"\]/);
  assert.match(shell, /href: "\/rooms\/available"/);
  assert.match(shell, /href: "\/rooms\/type-availability"/);
  assert.match(shell, /href: "\/reservations\/groups"/);
});
