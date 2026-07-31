// The posting outcome must reach the operator. Before this, a failed posting RPC
// redirected exactly like a success — the reservation screen refreshed, no folio
// charge appeared and nothing said why (the production symptom of the pricing
// migrations that were never applied). These tests pin the classification, the
// TR/DE/EN wording and the success summary, plus the notice plumbing that renders
// them.

import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import type { AppLanguage } from "../lib/i18n";
import {
  classifyPostingError,
  reservationPostingMessage,
  reservationPostingSuccessMessage,
  summarizeFullStayResult,
  summarizeNightResult,
  type ReservationPostingErrorCode,
} from "../lib/reservation-pricing/posting-messages";
import { buildErrorRedirect, buildNoticeRedirect } from "../lib/url/error-redirect";

// lib/i18n pulls in next/headers, so the language list is restated here rather
// than imported (the same convention as tests/commercial-pricing-errors.test.ts).
const languages: AppLanguage[] = ["de", "tr", "en"];

const CODES: ReservationPostingErrorCode[] = [
  "pricing_schema_unavailable",
  "accommodation_posting_failed",
  "full_stay_posting_failed",
  "folio_locked",
  "already_posted",
];

test("every posting code has a distinct, non-empty message in TR, DE and EN", () => {
  for (const code of CODES) {
    const seen = new Set<string>();
    for (const lang of languages) {
      const message = reservationPostingMessage(code, lang as AppLanguage);
      assert.ok(message.trim().length > 0, `${code}/${lang} is empty`);
      // No raw SQL, signatures or PL/pgSQL context ever reaches the operator.
      assert.doesNotMatch(message, /select |insert into|pg_|plpgsql|uuid,/i, `${code}/${lang} leaks SQL`);
      seen.add(message);
    }
    assert.equal(seen.size, languages.length, `${code} reuses one message across languages`);
  }
});

test("the production failure (42703 record \"new\" has no field \"updated_by\") reads as a schema problem", () => {
  const classified = classifyPostingError(
    { code: "42703", message: 'record "new" has no field "updated_by"' },
    "full_stay",
  );
  assert.equal(classified.code, "pricing_schema_unavailable");
  assert.equal(classified.detail.code, "42703");
  const tr = reservationPostingMessage(classified.code, "tr", classified.detail);
  assert.match(tr, /migration/i, "the Turkish message tells the owner to apply migrations");
  assert.match(tr, /\[42703\]/, "the technical code is quotable in a bug report");
});

test("a missing RPC is a schema problem, not a mysterious posting failure", () => {
  for (const error of [
    { code: "PGRST202", message: "Could not find the function public.post_full_reservation_stay(...) in the schema cache" },
    { code: "42883", message: "function public.post_full_reservation_stay(uuid, uuid, text) does not exist" },
    { code: "42P01", message: 'relation "public.reservation_night_prices" does not exist' },
  ]) {
    assert.equal(classifyPostingError(error, "full_stay").code, "pricing_schema_unavailable", error.code);
  }
});

test("a locked folio is reported as a locked folio, and the scope decides the generic failure", () => {
  assert.equal(classifyPostingError({ code: "PT423", message: "folio_locked" }, "night").code, "folio_locked");
  assert.equal(classifyPostingError({ code: "PT409", message: "folio_idempotency_conflict" }, "night").code, "accommodation_posting_failed");
  assert.equal(classifyPostingError({ code: "PT409", message: "folio_idempotency_conflict" }, "full_stay").code, "full_stay_posting_failed");
});

test("the success message reports nights, total and skipped zero-price nights", () => {
  const summary = { nightsPosted: 3, totalCents: 30000, zeroPriceSkipped: 1, currency: "EUR" };
  const tr = reservationPostingSuccessMessage(summary, "tr");
  assert.match(tr, /3 gece/);
  assert.match(tr, /1 sıfır tutarlı gece/);
  assert.match(reservationPostingSuccessMessage(summary, "de"), /3 Nacht\/Nächte gebucht/);
  assert.match(reservationPostingSuccessMessage(summary, "en"), /3 night\(s\) posted/);
  for (const lang of languages) {
    assert.match(reservationPostingSuccessMessage(summary, lang as AppLanguage), /300[.,]00/, `${lang} shows the amount`);
  }
});

test("a stay with no zero-price nights does not mention skipped nights", () => {
  const message = reservationPostingSuccessMessage(
    { nightsPosted: 2, totalCents: 18000, zeroPriceSkipped: 0, currency: "EUR" },
    "en",
  );
  assert.match(message, /2 night\(s\) posted/);
  assert.doesNotMatch(message, /skipped/);
});

test("full-stay results are summarised from what the RPC actually returned", () => {
  const summary = summarizeFullStayResult(
    {
      night_ids: ["n1", "n2", "n3", "n4"],
      folio_entry_ids: ["f1", "f2", "f3"],
      zero_price_nights: ["2073-03-12"],
      posted_amount_cents: 60000,
      idempotent_replay: false,
    },
    "EUR",
  );
  assert.deepEqual(
    { n: summary.nightsPosted, t: summary.totalCents, z: summary.zeroPriceSkipped, r: summary.idempotentReplay },
    { n: 3, t: 60000, z: 1, r: false },
  );
});

test("an already fully posted stay reports the replay instead of \"0 nights posted\"", () => {
  const summary = summarizeFullStayResult(
    { night_ids: [], folio_entry_ids: [], zero_price_nights: [], posted_amount_cents: 0, idempotent_replay: true },
    "EUR",
  );
  assert.equal(summary.nightsPosted, 0);
  assert.equal(summary.idempotentReplay, true);
  assert.equal(
    reservationPostingSuccessMessage(summary, "tr"),
    reservationPostingMessage("already_posted", "tr"),
  );
});

test("a single night summarises as one posted night, a free night as a skipped one", () => {
  const paid = summarizeNightResult({ folio_entry_id: "f1", created: true, zero_amount: false }, 12500, "EUR");
  assert.deepEqual({ n: paid.nightsPosted, t: paid.totalCents, z: paid.zeroPriceSkipped }, { n: 1, t: 12500, z: 0 });
  const free = summarizeNightResult({ folio_entry_id: null, created: true, zero_amount: true }, 0, "EUR");
  assert.deepEqual({ n: free.nightsPosted, t: free.totalCents, z: free.zeroPriceSkipped }, { n: 0, t: 0, z: 1 });
});

test("notice redirects survive an existing query string and a fragment", () => {
  assert.equal(
    buildNoticeRedirect("/reservations?selected=abc&tab=pricing", "3 night(s) posted"),
    "/reservations?selected=abc&tab=pricing&notice=3%20night(s)%20posted",
  );
  assert.equal(buildNoticeRedirect("/reservations#top", "ok"), "/reservations?notice=ok#top");
  // The error path is unchanged by the refactor.
  assert.equal(buildErrorRedirect("/reservations?tab=pricing", "boom"), "/reservations?tab=pricing&error=boom");
});

test("the posting actions surface every outcome instead of redirecting silently", async () => {
  const source = await readFile("server/actions/reservation-pricing.ts", "utf8");
  for (const action of ["postReservationNight", "postReservationFullStay"]) {
    const body = source.slice(source.indexOf(`export async function ${action}(`));
    const end = body.indexOf("\nexport async function ", 1);
    const scoped = end === -1 ? body : body.slice(0, end);
    assert.match(scoped, /classifyPostingError\(error,/, `${action} classifies its RPC error`);
    assert.match(scoped, /actionNotice\(/, `${action} confirms success`);
    assert.doesNotMatch(scoped, /actionError\(returnTo, error\.message\)/, `${action} still leaks the raw DB message`);
  }
});

test("the reservations page renders the notice banner", async () => {
  const page = await readFile("app/(app)/reservations/page.tsx", "utf8");
  assert.match(page, /notice\?: string/, "the page accepts a notice param");
  assert.match(page, /data-testid="reservation-notice"/, "the page renders the notice banner");
});
