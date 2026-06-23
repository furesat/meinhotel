import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { buildErrorRedirect } from "../lib/url/error-redirect";

describe("buildErrorRedirect", () => {
  it("uses ? for a plain path", () => {
    assert.equal(
      buildErrorRedirect("/payments", "Cash is disabled."),
      "/payments?error=Cash%20is%20disabled.",
    );
  });

  it("uses & when the path already has a query string", () => {
    assert.equal(
      buildErrorRedirect("/reservations?selected=abc&tab=folio", "Folio is locked."),
      "/reservations?selected=abc&tab=folio&error=Folio%20is%20locked.",
    );
  });

  it("does not produce a malformed double-? URL", () => {
    const url = buildErrorRedirect("/reservations?selected=abc", "Boom");
    assert.equal(url.indexOf("?"), url.lastIndexOf("?"), "URL must contain exactly one '?'");
  });

  it("encodes special characters in the message", () => {
    assert.equal(
      buildErrorRedirect("/x", "a & b = c?"),
      "/x?error=a%20%26%20b%20%3D%20c%3F",
    );
  });

  it("keeps the error param before a trailing fragment", () => {
    assert.equal(
      buildErrorRedirect("/reservations?selected=abc#folio", "Folio is locked."),
      "/reservations?selected=abc&error=Folio%20is%20locked.#folio",
    );
  });

  it("adds the query with ? when only a fragment is present", () => {
    assert.equal(
      buildErrorRedirect("/payments#form", "Boom"),
      "/payments?error=Boom#form",
    );
  });
});
