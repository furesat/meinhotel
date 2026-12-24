// Supabase answers with at most 1,000 rows per request (`max_rows`) and does not
// say that more exist, whatever `.limit()` asks for. Totals, balances and
// registers built on such an answer are silently too small, so anything that
// adds up or must be complete reads page by page through this helper.

export const PAGE_SIZE = 1000;
/** Pages requested at the same time once the first one came back full. */
const PARALLEL_PAGES = 4;

type Page<T> = { data: T[] | null; error: { message: string; code?: string } | null };

/**
 * Runs `page(from, to)` until a page is not full. The query must have a unique
 * order (add `.order("id")` last), otherwise rows can repeat or go missing
 * between pages. Stops at the first error and returns it with no rows, so a
 * partial result can never be mistaken for a complete one.
 */
export async function fetchAllRows<T>(
  page: (from: number, to: number) => PromiseLike<Page<T>>,
  maxRows = Number.POSITIVE_INFINITY,
): Promise<{ data: T[]; error: { message: string; code?: string } | null }> {
  const rows: T[] = [];
  let next = 0;
  let parallel = 1;
  while (next < maxRows) {
    const starts = Array.from({ length: parallel }, (_, i) => next + i * PAGE_SIZE).filter((start) => start < maxRows);
    const pages = await Promise.all(starts.map((start) => page(start, Math.min(start + PAGE_SIZE, maxRows) - 1)));
    for (const [index, result] of pages.entries()) {
      if (result.error) return { data: [], error: result.error };
      const data = result.data ?? [];
      rows.push(...data);
      if (data.length < Math.min(PAGE_SIZE, maxRows - starts[index])) return { data: rows, error: null };
    }
    next = starts[starts.length - 1] + PAGE_SIZE;
    parallel = PARALLEL_PAGES;
  }
  return { data: rows, error: null };
}

/** Splits ids so that an `in (…)` filter stays inside the allowed URL length. */
export function chunkIds<T>(ids: readonly T[], size = 100): T[][] {
  return Array.from({ length: Math.ceil(ids.length / size) }, (_, i) => ids.slice(i * size, (i + 1) * size));
}

/** `fetchAllRows` for an `in (…)` filter: every id slice is read completely. */
export async function fetchAllByIds<T>(
  ids: readonly string[],
  page: (ids: string[], from: number, to: number) => PromiseLike<Page<T>>,
): Promise<{ data: T[]; error: { message: string; code?: string } | null }> {
  const results = await Promise.all(chunkIds([...new Set(ids)]).map((slice) => fetchAllRows<T>((from, to) => page(slice, from, to))));
  const error = results.find((result) => result.error)?.error ?? null;
  return { data: error ? [] : results.flatMap((result) => result.data), error };
}
