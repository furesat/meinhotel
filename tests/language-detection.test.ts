import test from "node:test";
import assert from "node:assert/strict";
import { resolveAppLanguage } from "../lib/language-detection";

test("persisted manual choice always wins", () => {
  assert.equal(resolveAppLanguage({
    persistedLanguage: "en",
    acceptLanguage: "de-AT,de;q=0.9",
    country: "AT",
  }), "en");
});

test("German primary browser language wins over geolocation", () => {
  assert.equal(resolveAppLanguage({
    acceptLanguage: "de-DE,de;q=0.9,en;q=0.8",
    country: "TR",
  }), "de");
});

test("Turkish primary browser language wins over geolocation", () => {
  assert.equal(resolveAppLanguage({
    acceptLanguage: "tr-TR,tr;q=0.9,en;q=0.8",
    country: "AT",
  }), "tr");
});

test("DACH and Liechtenstein default to German when browser is neither DE nor TR", () => {
  for (const country of ["DE", "AT", "CH", "LI"]) {
    assert.equal(resolveAppLanguage({
      acceptLanguage: "en-US,en;q=0.9",
      country,
    }), "de");
  }
});

test("Turkey and explicit Northern Cyprus provider codes default to Turkish", () => {
  for (const country of ["TR", "KKTC", "TRNC", "CY-N", "Northern Cyprus"]) {
    assert.equal(resolveAppLanguage({
      acceptLanguage: "en-GB,en;q=0.9",
      country,
    }), "tr");
  }
});

test("Northern Cyprus city fallback handles providers that report country as CY", () => {
  assert.equal(resolveAppLanguage({
    acceptLanguage: "en-GB,en;q=0.9",
    country: "CY",
    city: "Kyrenia",
  }), "tr");

  assert.equal(resolveAppLanguage({
    acceptLanguage: "en-GB,en;q=0.9",
    country: "CY",
    city: "Limassol",
  }), "en");
});

test("all other countries default to English", () => {
  assert.equal(resolveAppLanguage({
    acceptLanguage: "en-US,en;q=0.9",
    country: "US",
  }), "en");
});

test("secondary German or Turkish browser languages do not override the primary language", () => {
  assert.equal(resolveAppLanguage({
    acceptLanguage: "en-US,en;q=0.9,tr;q=0.8,de;q=0.7",
    country: "US",
  }), "en");
});
