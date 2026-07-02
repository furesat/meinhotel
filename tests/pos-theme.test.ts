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
    const button = hexToRgb(String(theme["--pos-accent"]))!;
    const text = hexToRgb(String(theme["--pos-primary-button-text"]))!;
    assert.ok(contrastRatio(button, text) >= 4.5, `${color} button text contrast should pass`);
    assert.notEqual(theme["--pos-accent"], "#FF00FF");
  }
});
