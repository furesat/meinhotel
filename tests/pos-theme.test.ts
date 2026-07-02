import assert from "node:assert/strict";
import { test } from "node:test";
import { contrastRatio, generateSafePosTheme, hexToRgb, normalizeHex, POS_THEME_PRESETS } from "../lib/pos/theme";

test("POS theme HEX normalization accepts short and full values", () => {
  assert.equal(normalizeHex("#ABC"), "#AABBCC");
  assert.equal(normalizeHex("ABC"), "#AABBCC");
  assert.equal(normalizeHex("#AABBCC"), "#AABBCC");
  assert.equal(normalizeHex("1E88E5"), "#1E88E5");
});

test("POS theme HEX normalization rejects invalid values", () => {
  assert.equal(normalizeHex("gold"), null);
  assert.equal(normalizeHex("12345"), null);
  assert.equal(normalizeHex("#ZZZZZZ"), null);
  assert.equal(normalizeHex(""), null);
});

test("all required POS theme presets exist", () => {
  assert.deepEqual(POS_THEME_PRESETS.map((preset) => preset.id), [
    "luxury-gold",
    "corporate-silver",
    "ocean-blue",
    "emerald-hotel",
    "burgundy-lounge",
    "copper-night",
    "midnight-purple",
    "minimal-mono",
  ]);
});

test("safe POS palette keeps extreme custom colors readable", () => {
  for (const color of ["#FFFFFF", "#000000", "#FF00FF", "#D6A852", "#0F766E"]) {
    const theme = generateSafePosTheme(color);
    assert.equal(theme["--pos-bg"], "#070503");
    assert.match(theme["--pos-primary-button-bg"], /linear-gradient/);
    assert.match(theme["--pos-light-primary-button-bg"], /linear-gradient/);
    const button = hexToRgb(String(theme["--pos-accent"]))!;
    const text = hexToRgb(String(theme["--pos-primary-button-text"]))!;
    assert.ok(contrastRatio(button, text) >= 4.5, `${color} button text contrast should pass`);
    assert.notEqual(theme["--pos-accent"], "#FF00FF");
  }
});

test("preset accents remain visibly distinct in dark and light theme variables", () => {
  const darkAccents = new Set<string>();
  const lightAccents = new Set<string>();
  for (const preset of POS_THEME_PRESETS) {
    const theme = generateSafePosTheme(preset.accent);
    darkAccents.add(String(theme["--pos-accent"]));
    lightAccents.add(String(theme["--pos-light-accent"]));
    assert.notEqual(theme["--pos-active-bg"], theme["--pos-light-active-bg"]);
    assert.notEqual(theme["--pos-card-surface"], theme["--pos-light-card-surface"]);
  }
  assert.equal(darkAccents.size, POS_THEME_PRESETS.length);
  assert.equal(lightAccents.size, POS_THEME_PRESETS.length);
});


test("light POS palette creates layered premium surfaces", () => {
  for (const preset of POS_THEME_PRESETS) {
    const theme = generateSafePosTheme(preset.accent);
    assert.ok(theme["--pos-light-receipt-bg"], `${preset.id} should expose a themed light receipt surface`);
    assert.notEqual(theme["--pos-light-bg"], theme["--pos-light-panel"], `${preset.id} needs page/card separation`);
    assert.notEqual(theme["--pos-light-panel"], theme["--pos-light-card"], `${preset.id} needs layered card surfaces`);
    assert.match(theme["--pos-light-active-shadow"], /rgba/, `${preset.id} needs a visible light active elevation`);
    assert.match(theme["--pos-light-chart-bar"], /linear-gradient/, `${preset.id} needs a themed light chart accent`);
  }
});
