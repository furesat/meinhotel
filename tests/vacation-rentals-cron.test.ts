import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { CRON_TOKEN_CONTEXT, cronToken, pickDueFeeds, runWithBudget, verifyCronAuthorization } from "../lib/vacation-rentals/cron";

test("cron authorization: HMAC of the service key, optional CRON_SECRET", () => {
  const env = { serviceRoleKey: "service-key-123" };
  const token = cronToken(env.serviceRoleKey);
  assert.match(token, /^[0-9a-f]{64}$/);
  assert.ok(verifyCronAuthorization(`Bearer ${token}`, env));
  assert.ok(verifyCronAuthorization(`bearer ${token}`, env));
  assert.ok(!verifyCronAuthorization(`Bearer ${env.serviceRoleKey}`, env)); // the raw key itself is not the token
  assert.ok(!verifyCronAuthorization(`Bearer ${token.slice(1)}`, env));
  assert.ok(!verifyCronAuthorization(null, env));
  assert.ok(!verifyCronAuthorization(`Bearer ${token}`, {}));
  assert.ok(verifyCronAuthorization("Bearer a-long-cron-secret-value", { cronSecret: "a-long-cron-secret-value" }));
  assert.ok(!verifyCronAuthorization("Bearer short", { cronSecret: "short" })); // too short to trust
});

test("the Netlify scheduler signs with the same context string", () => {
  const source = readFileSync("netlify/functions/vr-sync.mts", "utf8");
  assert.ok(source.includes(`"${CRON_TOKEN_CONTEXT}"`));
  assert.match(source, /schedule: "\*\/15 \* \* \* \*"/);
});

test("pickDueFeeds: never-synced first, then stalest, skip fresh, cap", () => {
  const now = new Date("2026-09-25T12:00:00Z");
  const feeds = [
    { id: "fresh", last_synced_at: "2026-09-25T11:55:00Z" },
    { id: "old", last_synced_at: "2026-09-25T10:00:00Z" },
    { id: "never", last_synced_at: null },
    { id: "older", last_synced_at: "2026-09-24T10:00:00Z" },
    { id: "edge", last_synced_at: "2026-09-25T11:50:00Z" },
  ];
  assert.deepEqual(pickDueFeeds(feeds, now).map((f) => f.id), ["never", "older", "old", "edge"]);
  assert.deepEqual(pickDueFeeds(feeds, now, 10, 2).map((f) => f.id), ["never", "older"]);
});

test("runWithBudget: bounded concurrency, stops starting work after the deadline", async () => {
  let inFlight = 0;
  let peak = 0;
  const done: number[] = [];
  const ran = await runWithBudget([1, 2, 3, 4, 5, 6, 7], 3, Date.now() + 10_000, async (n) => {
    inFlight += 1;
    peak = Math.max(peak, inFlight);
    await new Promise((r) => setTimeout(r, 5));
    done.push(n);
    inFlight -= 1;
  });
  assert.equal(ran, 7);
  assert.equal(peak, 3);
  assert.deepEqual([...done].sort(), [1, 2, 3, 4, 5, 6, 7]);
  assert.equal(await runWithBudget([1, 2, 3], 2, Date.now() - 1, async () => undefined), 0);
  assert.equal(await runWithBudget([], 4, Date.now() + 1000, async () => undefined), 0);
});
