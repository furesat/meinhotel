import test from "node:test";
import assert from "node:assert/strict";
import {
  commercialPricingMessage,
  safeCommercialMessage,
  CommercialPricingError,
  type CommercialPricingErrorCode,
} from "../lib/commercial-pricing/errors";
import type { AppLanguage } from "../lib/i18n";

// Every typed pricing error resolves to a safe, non-empty TR/DE/EN message that
// never leaks raw SQL — including the codes this phase adds.

const NEW_CODES: CommercialPricingErrorCode[] = [
  "child_age_missing",
  "pricing_not_found",
  "pricing_conflict",
  "contract_invalid",
  "rate_period_missing",
  "currency_rate_missing",
  "zero_price_approval_required",
  "pricing_changed",
  "pricing_update_conflict",
];
const LANGS: AppLanguage[] = ["tr", "de", "en"];

test("every new pricing error code has a non-empty message in TR/DE/EN", () => {
  for (const code of NEW_CODES) {
    for (const lang of LANGS) {
      const message = commercialPricingMessage(code, lang);
      assert.equal(typeof message, "string");
      assert.ok(message.trim().length > 5, `${code}/${lang} must be a real message`);
      assert.doesNotMatch(message, /PT\d|errcode|SQLSTATE|\bnull\b|\bundefined\b/i, `${code}/${lang} must not leak internals`);
    }
  }
});

test("child_age_missing names the missing child slot as a human label", () => {
  const tr = commercialPricingMessage("child_age_missing", "tr", { missingChildSlots: ["child-0", "child-2"] });
  assert.match(tr, /Çocuk 1/);
  assert.match(tr, /Çocuk 3/);
  const en = commercialPricingMessage("child_age_missing", "en", { missingChildSlots: ["child-1"] });
  assert.match(en, /Child 2/);
});

test("safeCommercialMessage maps a thrown typed error and falls back for unknown throws", () => {
  const typed = safeCommercialMessage(new CommercialPricingError("pricing_update_conflict"), "en");
  assert.match(typed, /changed by someone else/i);
  const unknown = safeCommercialMessage(new Error("boom: relation does not exist"), "en");
  assert.doesNotMatch(unknown, /relation does not exist/);
  assert.ok(unknown.length > 5);
});
