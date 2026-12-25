import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import AppError from "../app/(app)/error";
import { LanguageProvider } from "../components/i18n/language-context";
import { errorScreenStrings, languageFromCookie } from "../lib/system/error-screen-i18n";

(globalThis as { React?: typeof React }).React = React;

test("a screen that fails speaks the user's language and keeps technical details to itself", () => {
  const error = Object.assign(new Error("relation \"x\" does not exist"), { digest: "4711" });
  for (const language of ["de", "en", "tr"] as const) {
    const html = renderToStaticMarkup(
      React.createElement(LanguageProvider, { language } as React.ComponentProps<typeof LanguageProvider>, React.createElement(AppError, { error, reset: () => {} })),
    );
    const t = errorScreenStrings[language];
    for (const text of [t.title, t.body, t.retry, t.dashboard, "4711"]) assert.ok(html.includes(text), `${language}: ${text}`);
    assert.ok(!html.includes("does not exist"), "the technical message belongs to the system messages");
  }
});

test("the root crash screen reads the language cookie and falls back to German", () => {
  assert.equal(languageFromCookie("a=1; meinhotel_lang=tr; b=2"), "tr");
  assert.equal(languageFromCookie("meinhotel_lang=en"), "en");
  assert.equal(languageFromCookie("meinhotel_lang=xx"), "de");
  assert.equal(languageFromCookie(""), "de");
});
