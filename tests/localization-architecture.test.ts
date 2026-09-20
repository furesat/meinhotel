import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  DEFAULT_LOCALE,
  LOCALIZATION_SURFACES,
  LOCALE_ROLLOUT_QUEUE,
  SUPPORTED_LOCALES,
  localeToIntlTag,
} from "../lib/localization/registry";
import { AUTO_LANGUAGE_VALUES } from "../lib/language-detection";

const root = resolve(import.meta.dirname, "..");
const source = (path: string) => readFileSync(resolve(root, path), "utf8");

test("central locale registry matches the runtime language list", () => {
  // lib/i18n.ts cannot be imported here (it pulls in next/headers), and the
  // literal list has since moved into lib/language-detection, so read the list
  // from THAT module and prove lib/i18n.ts still re-exports it unchanged.
  assert.deepEqual([...AUTO_LANGUAGE_VALUES], [...SUPPORTED_LOCALES]);
  assert.match(
    source("lib/i18n.ts"),
    /export const languages = AUTO_LANGUAGE_VALUES;/,
    "lib/i18n.ts must re-export the canonical language list, not redeclare it",
  );
  assert.ok(SUPPORTED_LOCALES.includes(DEFAULT_LOCALE));
});

test("every declared localization surface exists and is wired to the shared locale type", () => {
  for (const path of LOCALIZATION_SURFACES) {
    const text = source(path);
    assert.ok(text.length > 0, `${path} is empty`);
    if (path !== "lib/i18n.ts") {
      assert.match(text, /AppLanguage|SupportedLocale/, `${path} is not wired to the shared locale type`);
    }
  }
});

test("no rollout locale can be advertised before full localization is implemented", () => {
  for (const locale of LOCALE_ROLLOUT_QUEUE) {
    assert.ok(!SUPPORTED_LOCALES.includes(locale as never), `${locale} is both supported and still queued`);
  }
});

test("all supported locales have explicit Intl formatting tags", () => {
  for (const locale of SUPPORTED_LOCALES) {
    const tag = localeToIntlTag(locale);
    assert.ok(Intl.getCanonicalLocales(tag).length === 1, `${locale} has an invalid Intl tag`);
  }
});

test("all localized dictionary surfaces mention every supported locale", () => {
  for (const path of LOCALIZATION_SURFACES) {
    const text = source(path);
    for (const locale of SUPPORTED_LOCALES) {
      const quoted = new RegExp(`[\\"']${locale}[\\"']|\\b${locale}\\b`);
      assert.match(text, quoted, `${path} does not mention supported locale ${locale}`);
    }
  }
});
