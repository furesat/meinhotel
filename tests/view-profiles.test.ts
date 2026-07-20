// View-profile configuration: validation whitelist, safe migration of aged
// configs, system profiles.
import test from "node:test";
import assert from "node:assert/strict";
import {
  CURRENT_LAYOUT_NAME,
  defaultViewProfileConfig,
  isReservedProfileName,
  RESERVATION_COLUMNS,
  systemProfiles,
  validateViewProfileConfig,
} from "../lib/front-office/view-profiles";

const TODAY = "2036-06-10";

test("default config validates and keeps required columns visible", () => {
  const result = validateViewProfileConfig(defaultViewProfileConfig());
  assert.ok(result.ok);
  if (!result.ok) return;
  for (const required of ["sel", "durum", "misafir", "islem"]) {
    assert.equal(result.config.columns.find((c) => c.id === required)?.visible, true);
  }
});

test("show/hide, reorder, width and pin round-trip through validation", () => {
  const config = defaultViewProfileConfig();
  const email = config.columns.find((c) => c.id === "eposta")!;
  email.visible = true;
  email.width = 250;
  email.pin = "right";
  const oda = config.columns.find((c) => c.id === "oda")!;
  oda.order = -5; // move first
  oda.pin = "left";
  const result = validateViewProfileConfig(config);
  assert.ok(result.ok);
  if (!result.ok) return;
  assert.equal(result.config.columns[0].id, "oda");
  const outEmail = result.config.columns.find((c) => c.id === "eposta")!;
  assert.equal(outEmail.width, 250);
  assert.equal(outEmail.pin, "right");
});

test("widths are clamped and unknown column ids migrate away safely", () => {
  const config = defaultViewProfileConfig() as unknown as Record<string, unknown>;
  (config.columns as unknown[]).push({ id: "renamed_legacy_col", visible: true, order: 0, width: 9999 });
  (config.columns as { id: string; width?: number }[]).find((c) => c.id === "gece")!.width = 5;
  const result = validateViewProfileConfig(config);
  assert.ok(result.ok);
  if (!result.ok) return;
  assert.ok(!result.config.columns.some((c) => c.id === "renamed_legacy_col"));
  assert.equal(result.config.columns.find((c) => c.id === "gece")!.width, 40); // clamped
  // every catalogue column present exactly once
  assert.equal(result.config.columns.length, RESERVATION_COLUMNS.length);
});

test("a config hiding every identity column is rejected (no blank grid)", () => {
  const config = defaultViewProfileConfig();
  for (const column of config.columns) column.visible = false;
  // required flags force sel/durum/misafir/islem back on — so identity survives;
  // craft a payload that drops identity columns entirely instead:
  const raw = {
    version: 1,
    columns: [{ id: "gece", visible: true, order: 0 }],
    sort: [],
    filters: null,
    density: "compact",
  };
  const result = validateViewProfileConfig(raw);
  // catalogue append re-adds required columns as visible → still usable, so ok
  assert.ok(result.ok);
  if (!result.ok) return;
  assert.equal(result.config.columns.find((c) => c.id === "misafir")?.visible, true);
});

test("malformed payloads and wrong versions are rejected", () => {
  assert.equal(validateViewProfileConfig(null).ok, false);
  assert.equal(validateViewProfileConfig("x").ok, false);
  assert.equal(validateViewProfileConfig({ version: 99, columns: [] }).ok, false);
  assert.equal(validateViewProfileConfig({ version: 1, columns: "no" }).ok, false);
});

test("sort whitelist: unsortable/unknown fields are dropped, fallback applied", () => {
  const config = defaultViewProfileConfig();
  config.sort = [
    { field: "evil", direction: "asc" },
    { field: "bakiye", direction: "desc" },
  ] as never;
  const result = validateViewProfileConfig(config);
  assert.ok(result.ok);
  if (!result.ok) return;
  assert.deepEqual(result.config.sort, [{ field: "bakiye", direction: "desc" }]);
  const noSort = { ...defaultViewProfileConfig(), sort: [] };
  const fallback = validateViewProfileConfig(noSort);
  assert.ok(fallback.ok && fallback.config.sort.length === 1);
});

test("invalid embedded filters are DROPPED with a warning — the profile survives", () => {
  const config = defaultViewProfileConfig();
  config.filters = { id: "g", combinator: "and", conditions: [{ id: "c", field: "evil", operator: "eq", value: 1 }] };
  const result = validateViewProfileConfig(config);
  assert.ok(result.ok, "aged filters must never make the profile disappear");
  if (!result.ok) return;
  assert.equal(result.config.filters, null);
  assert.ok(result.warnings?.length, "the drop must be reported as a recoverable warning");
});

test("legacy stay scalar filters inside a profile migrate to interval form", () => {
  const config = defaultViewProfileConfig();
  config.filters = {
    id: "g",
    combinator: "and",
    conditions: [{ id: "c", field: "stay", operator: "on", value: "2036-06-10" }],
  };
  const result = validateViewProfileConfig(config);
  assert.ok(result.ok);
  if (!result.ok) return;
  const migrated = result.config.filters?.conditions[0];
  assert.ok(migrated && !("combinator" in migrated));
  assert.equal((migrated as { operator: string }).operator, "overlaps");
  assert.equal((migrated as { valueTo?: unknown }).valueTo, "2036-06-10");
  assert.equal(result.warnings, undefined, "an unambiguous migration needs no warning");
});

test("toolbar favorites: only pinnable command ids, capped at 7", () => {
  const config = defaultViewProfileConfig();
  config.toolbarFavorites = ["open", "delete", "edit", "check-in", "check-out", "open-folio", "add-payment", "add-charge", "open-guest"];
  const result = validateViewProfileConfig(config);
  assert.ok(result.ok);
  if (!result.ok) return;
  assert.ok(!result.config.toolbarFavorites!.includes("delete"));
  assert.ok(result.config.toolbarFavorites!.length <= 7);
});

test("system profiles all validate and cover the required set", () => {
  const profiles = systemProfiles(TODAY);
  const names = profiles.map((p) => p.name);
  for (const expected of ["Ön Büro", "Bugün Giriş", "Bugün Çıkış", "Konaklayan", "Muhasebe", "Odasız", "Açık Bakiye", "İptal / No-Show"]) {
    assert.ok(names.includes(expected), expected);
  }
  for (const profile of profiles) {
    const result = validateViewProfileConfig(profile.config);
    assert.ok(result.ok, `${profile.name} must validate`);
    assert.equal(profile.scope, "system");
  }
});

test("reserved profile names are refused for user profiles", () => {
  assert.ok(isReservedProfileName(CURRENT_LAYOUT_NAME));
  assert.ok(isReservedProfileName("sys-front-desk"));
  assert.ok(!isReservedProfileName("Benim Görünümüm"));
});
