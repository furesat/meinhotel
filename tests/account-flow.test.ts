import test from "node:test";
import assert from "node:assert/strict";
import { accountErrorKey, getAccountStrings, isAccountErrorKey } from "../lib/account/i18n";
import { buildAccountMail } from "../lib/account/mail";
import { accountLinkUrl, isAccountLinkType, openedByMailLink, safeNextPath } from "../lib/account/session";
import { PMS_PRIVACY } from "../lib/legal/pms-privacy";
import { usesKbs } from "../lib/kbs/country";

test("after signing in, the user only ever lands on this site", () => {
  assert.equal(safeNextPath("/reservations?selected=1#x"), "/reservations?selected=1#x");
  for (const bad of ["//evil.example", "/\\evil.example", "https://evil.example", "javascript:alert(1)", "/\tevil", "", null, undefined, "/login", "/auth/confirm?x=1", "/register"]) {
    assert.equal(safeNextPath(bad), "/dashboard", String(bad));
  }
  assert.equal(safeNextPath("/login-help"), "/login-help");
});

const token = (amr: unknown) => `h.${Buffer.from(JSON.stringify({ amr })).toString("base64url")}.s`;

test("a password may be set without the old one only right after opening a mail link", () => {
  const now = 1_000_000;
  assert.equal(openedByMailLink(token([{ method: "otp", timestamp: now - 30 }]), now), true);
  assert.equal(openedByMailLink(token([{ method: "invite", timestamp: now - 30 }]), now), true);
  assert.equal(openedByMailLink(token([{ method: "otp", timestamp: now - 7200 }]), now), false);
  assert.equal(openedByMailLink(token([{ method: "password", timestamp: now }, { method: "otp", timestamp: now }]), now), false);
  for (const bad of [null, "", "x", "a.b.c", token([]), token("otp"), token([{ method: "otp" }])]) assert.equal(openedByMailLink(bad, now), false);
});

test("mail links carry the token to the confirmation page of this site", () => {
  const url = new URL(accountLinkUrl("https://app.fures.tech", "recovery", "a+b/c="));
  assert.equal(url.origin + url.pathname, "https://app.fures.tech/auth/open");
  assert.equal(url.searchParams.get("token_hash"), "a+b/c=");
  assert.ok(isAccountLinkType("invite") && !isAccountLinkType("magiclink"));
});

const shape = (value: unknown): unknown => (value && typeof value === "object" ? Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, shape(inner)])) : typeof value);

test("account and privacy texts are complete in all three languages", () => {
  for (const language of ["en", "tr"] as const) {
    assert.deepEqual(shape(getAccountStrings(language)), shape(getAccountStrings("de")));
    assert.equal(PMS_PRIVACY[language].sections.length, PMS_PRIVACY.de.sections.length);
  }
  assert.equal(getAccountStrings("xx"), getAccountStrings("de"));
});

test("sign-in errors map to our own texts and never reveal whether an account exists", () => {
  assert.ok(isAccountErrorKey(accountErrorKey({ code: "something_new" })));
  assert.ok(!isAccountErrorKey("<script>") && !isAccountErrorKey("constructor"));
  assert.equal(accountErrorKey({ code: "invalid_credentials" }), accountErrorKey({ code: "user_not_found" }));
});

test("invitation mail names hotel and role, escapes them and offers the plain link", () => {
  const strings = getAccountStrings("de");
  const mail = buildAccountMail({ kind: "invite", url: "https://app.fures.tech/auth/open?type=invite&token_hash=x", strings, hotel: "Post <b>", role: "Rezeption" });
  assert.match(mail.subject, /Einladung zu Post <b>/);
  assert.ok(mail.html.includes("Post &lt;b&gt;") && !mail.html.includes("Post <b>") && mail.html.includes("type=invite&amp;token_hash=x"));
  assert.ok(mail.text.includes("Rezeption") && mail.text.includes("token_hash=x"));
});

test("the Turkish police list appears only for hotels in Turkey", () => {
  assert.equal(usesKbs({ country: "AT", timezone: "Europe/Istanbul" }), false);
  assert.equal(usesKbs({ country: "TR" }), true);
  assert.equal(usesKbs({ country: "", timezone: "Europe/Istanbul" }), true);
  assert.equal(usesKbs({ country: null, timezone: "Europe/Vienna" }), false);
  assert.equal(usesKbs(null), false);
});
