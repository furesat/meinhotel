import test from "node:test";
import assert from "node:assert/strict";
import { formatMoneyCents } from "../lib/invoices/money";
import { formatCentsForMoneyInput, parseMoneyDisplayToCents } from "../lib/money/display";

test("money input always means major currency units", () => {
  assert.equal(parseMoneyDisplayToCents("1"), 100);
  assert.equal(parseMoneyDisplayToCents("1,20"), 120);
  assert.equal(parseMoneyDisplayToCents("1.20"), 120);
  assert.equal(parseMoneyDisplayToCents("12,50 €"), 1250);
  assert.equal(parseMoneyDisplayToCents("100"), 10000);
  assert.equal(parseMoneyDisplayToCents("1.234,56"), 123456);
  assert.equal(parseMoneyDisplayToCents("1,234.56"), 123456);
});

test("three trailing digits are treated as a thousands group, not fractions of a cent", () => {
  assert.equal(parseMoneyDisplayToCents("1.234"), 123400);
  assert.equal(parseMoneyDisplayToCents("12.345"), 1234500);
});

test("editable values are formatted with exactly two decimals", () => {
  assert.equal(formatCentsForMoneyInput(100), "1,00");
  assert.equal(formatCentsForMoneyInput(120), "1,20");
  assert.equal(formatCentsForMoneyInput(1250), "12,50");
  assert.equal(formatCentsForMoneyInput(-120), "-1,20");
});

test("displayed EUR values always show two decimal places", () => {
  assert.match(formatMoneyCents(100, "EUR", "de-AT"), /1,00/);
  assert.match(formatMoneyCents(120, "EUR", "de-AT"), /1,20/);
});
