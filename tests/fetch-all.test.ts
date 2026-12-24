import test from "node:test";
import assert from "node:assert/strict";
import { chunkIds, fetchAllByIds, fetchAllRows, PAGE_SIZE } from "../lib/supabase/fetch-all";

/** Behaves like PostgREST: never more than PAGE_SIZE rows, however many are asked for. */
function table(count: number) {
  const calls: [number, number][] = [];
  const rows = Array.from({ length: count }, (_, i) => i);
  return {
    calls,
    page: async (from: number, to: number) => {
      calls.push([from, to]);
      return { data: rows.slice(from, Math.min(to + 1, from + PAGE_SIZE)), error: null };
    },
  };
}

test("every row arrives exactly once and in order", async () => {
  for (const count of [0, 1, 999, 1000, 1001, 5000, 12345]) {
    const { data, error } = await fetchAllRows<number>(table(count).page);
    assert.equal(error, null);
    assert.equal(data.length, count);
    assert.ok(data.every((value, index) => value === index));
  }
});

test("a small table costs one request", async () => {
  const small = table(40);
  await fetchAllRows(small.page);
  assert.equal(small.calls.length, 1);
});

test("an upper bound is respected", async () => {
  const { data } = await fetchAllRows<number>(table(9000).page, 2500);
  assert.equal(data.length, 2500);
});

test("an error on a later page returns no rows instead of half the total", async () => {
  const { data, error } = await fetchAllRows<number>(async (from) =>
    from === 0 ? { data: Array.from({ length: PAGE_SIZE }, (_, i) => i), error: null } : { data: null, error: { message: "timeout" } });
  assert.deepEqual(data, []);
  assert.equal(error?.message, "timeout");
});

test("ids are split, de-duplicated and an error in one slice is an error of the whole", async () => {
  assert.deepEqual(chunkIds([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
  const ids = Array.from({ length: 250 }, (_, i) => `id-${i}`);
  const seen: number[] = [];
  const ok = await fetchAllByIds<string>([...ids, "id-0"], async (slice) => { seen.push(slice.length); return { data: slice, error: null }; });
  assert.deepEqual(seen, [100, 100, 50]);
  assert.equal(ok.data.length, 250);
  const failed = await fetchAllByIds<string>(ids, async (slice) => (slice.includes("id-240") ? { data: null, error: { message: "x" } } : { data: slice, error: null }));
  assert.deepEqual(failed.data, []);
  assert.equal(failed.error?.message, "x");
});
