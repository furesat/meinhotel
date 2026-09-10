import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const source = (path: string) => readFileSync(resolve(root, path), "utf8");

test("payment and folio actions resolve the active app language", () => {
  const payments = source("server/actions/payments.ts");
  const folio = source("server/actions/folio.ts");

  assert.match(payments, /await getAppLanguage\(\)/);
  assert.match(payments, /paymentOutcomeMessage\(outcome, lang\)/);
  assert.match(payments, /appErrorMessage\(error\.code, lang\)/);

  assert.match(folio, /await getAppLanguage\(\)/);
  assert.match(folio, /toSafeErrorMessage\(new Error\(error\.message \?\? ""\), lang\)/);
});

test("payment classifier does not retain arbitrary driver messages", () => {
  const transactions = source("lib/payments/transactions.ts");
  assert.doesNotMatch(transactions, /return \{ kind: "error", message:/);
  assert.match(transactions, /return \{ kind: "error" \}/);
});
