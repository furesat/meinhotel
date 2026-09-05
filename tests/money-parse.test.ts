// The cash desk types money in whatever shape the operator learned. Every
// payment surface routes through parseMoneyToCents, so these cases ARE the
// contract — the regression that started this file turned "0.500" into 500,00
// because a thousands-separator rule swallowed a decimal point.

import test from "node:test";
import assert from "node:assert/strict";
import { parseMoneyToCents } from "@/lib/invoices/money";

test("Turkish/German grouping and decimals", () => {
  assert.equal(parseMoneyToCents("1.234,56"), 123456);
  assert.equal(parseMoneyToCents("1.500"), 150000, "TR/DE: dot groups thousands");
  assert.equal(parseMoneyToCents("12.345"), 1234500);
  assert.equal(parseMoneyToCents("1.234.567,89"), 123456789);
  assert.equal(parseMoneyToCents("0,5"), 50);
  assert.equal(parseMoneyToCents("0,50"), 50);
  assert.equal(parseMoneyToCents("90"), 9000);
});

test("English-style input parses to the same value", () => {
  assert.equal(parseMoneyToCents("1234.56"), 123456);
  assert.equal(parseMoneyToCents("12.50"), 1250);
  assert.equal(parseMoneyToCents("1,234,567.89"), 123456789);
  assert.equal(parseMoneyToCents("1.5"), 150);
});

test("REGRESSION: a leading zero is never a thousands group", () => {
  // The old per-form parser removed the dot here and charged 500,00.
  assert.equal(parseMoneyToCents("0.500"), 50);
  assert.equal(parseMoneyToCents("0.50"), 50);
  assert.equal(parseMoneyToCents("0.5"), 50);
});

test("currency symbols, spaces and stray text are ignored", () => {
  assert.equal(parseMoneyToCents("€ 1.234,56"), 123456);
  assert.equal(parseMoneyToCents("1 234,56"), 123456);
  assert.equal(parseMoneyToCents("  90,00 TRY "), 9000);
});

test("amounts are always non-negative — direction comes from the movement type", () => {
  assert.equal(parseMoneyToCents("-90"), 9000);
  assert.equal(parseMoneyToCents("-1.234,56"), 123456);
});

test("signed mode keeps a leading minus — folio/POS/invoice corrections", () => {
  assert.equal(parseMoneyToCents("-90", { signed: true }), -9000);
  assert.equal(parseMoneyToCents("-1.234,56", { signed: true }), -123456);
  assert.equal(parseMoneyToCents("-0.500", { signed: true }), -50);
  assert.equal(parseMoneyToCents("90", { signed: true }), 9000, "no minus stays positive");
  // A minus that is not leading is not a sign (e.g. a pasted range/reference).
  assert.equal(parseMoneyToCents("90-", { signed: true }), 9000);
});

test("unusable input is 0 so callers can treat it as 'nothing entered'", () => {
  assert.equal(parseMoneyToCents(""), 0);
  assert.equal(parseMoneyToCents("   "), 0);
  assert.equal(parseMoneyToCents("abc"), 0);
  assert.equal(parseMoneyToCents(","), 0);
  assert.equal(parseMoneyToCents("."), 0);
  assert.equal(parseMoneyToCents(undefined as unknown as string), 0);
});

test("sub-cent input rounds half away from zero, like the invoice totals", () => {
  assert.equal(parseMoneyToCents("1,005"), 101);
  assert.equal(parseMoneyToCents("1,004"), 100);
  assert.equal(parseMoneyToCents("1.2345"), 123);
});

test("more digits after a dot than a thousands group can hold stay decimal", () => {
  assert.equal(parseMoneyToCents("2.7182"), 272);
});
