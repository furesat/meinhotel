// Complete server-search engine for the Reservations Center.
//
// When the operator clicks "Sunucuda ara", the ENTIRE active search state
// travels to the server: advanced-filter AST, natural-language query and the
// basic status/room/guest controls. This module holds the pure, tested pieces:
// input validation, the combined predicate (identical semantics to the client
// — same NL module, same filter engine) and the bounded page-walk that
// evaluates EVERY candidate before truncating the result, so a match beyond
// the first display slice is still counted and an exact total is only claimed
// when every page was actually evaluated.

import {
  evaluateFilterGroup,
  validateFilterGroup,
  type FilterableReservationRow,
  type ReservationFilterGroup,
} from "@/lib/front-office/reservation-filters";
import { parseReservationQuery } from "@/lib/front-office/reservation-query";

export type ReservationServerSearchInput = {
  filter: ReservationFilterGroup | null;
  /** Natural-language smart-search text (same dictionary as the client). */
  searchText: string;
  /** Basic table controls — exactly what the UI shows. */
  status: string | null;
  room: string;
  guest: string;
};

const MAX_TEXT = 200;
const STATUSES = new Set(["inquiry", "confirmed", "checked_in", "checked_out", "cancelled", "no_show"]);

export function validateServerSearchInput(
  input: ReservationServerSearchInput,
): { ok: true } | { ok: false; error: string } {
  if (typeof input.searchText !== "string" || input.searchText.length > MAX_TEXT)
    return { ok: false, error: "Arama metni çok uzun." };
  if (typeof input.room !== "string" || input.room.length > MAX_TEXT)
    return { ok: false, error: "Oda filtresi geçersiz." };
  if (typeof input.guest !== "string" || input.guest.length > MAX_TEXT)
    return { ok: false, error: "Misafir filtresi geçersiz." };
  if (input.status != null && !STATUSES.has(input.status))
    return { ok: false, error: "Durum değeri geçersiz." };
  if (input.filter != null) {
    if (typeof input.filter !== "object")
      return { ok: false, error: "Filtre geçersiz." };
    const errors = validateFilterGroup(input.filter);
    if (errors.length) return { ok: false, error: `Filtre geçersiz: ${errors[0].message}` };
  }
  return { ok: true };
}

/** ONE combined predicate for the whole active search state: NL phrases +
 *  free text, basic status/room/guest controls and the advanced AST — all
 *  ANDed, byte-identical to what the client grid applies. */
export function buildSearchPredicate(
  input: ReservationServerSearchInput,
  today: string,
): (row: FilterableReservationRow) => boolean {
  const parsed = parseReservationQuery(input.searchText ?? "");
  const room = (input.room ?? "").trim();
  const guest = (input.guest ?? "").trim().toLowerCase();
  return (row) => {
    if (input.status && row.status !== input.status) return false;
    if (room && !(row.roomNumber ?? "").includes(room)) return false;
    if (guest && !row.guest.toLowerCase().includes(guest)) return false;
    if (!parsed.predicate(row, today)) return false;
    if (input.filter && !evaluateFilterGroup(row, input.filter, today)) return false;
    return true;
  };
}

export type PagedSearchOutcome<Row> = {
  rows: Row[];
  /** Matches across every EVALUATED page (≥ rows.length). */
  total: number;
  /** True only when every candidate page was fetched and evaluated. */
  exactTotal: boolean;
  /** True when more matches exist than the returned display slice. */
  hasMore: boolean;
};

/**
 * Bounded page-walk: fetch candidate pages, evaluate the COMPLETE predicate on
 * every row before any truncation, accumulate the true match count and keep
 * only the display slice. Stops honestly at maxPages: exactTotal then reports
 * false and the caller must not present the count as complete.
 */
export async function runPagedReservationSearch<Row extends FilterableReservationRow>(options: {
  fetchPage: (offset: number, limit: number) => Promise<Row[]>;
  predicate: (row: Row) => boolean;
  pageSize: number;
  maxPages: number;
  resultLimit: number;
}): Promise<PagedSearchOutcome<Row>> {
  const { fetchPage, predicate, pageSize, maxPages, resultLimit } = options;
  const rows: Row[] = [];
  let total = 0;
  let exactTotal = true;
  for (let page = 0; page < maxPages; page += 1) {
    const batch = await fetchPage(page * pageSize, pageSize);
    for (const row of batch) {
      if (!predicate(row)) continue;
      total += 1;
      if (rows.length < resultLimit) rows.push(row);
    }
    if (batch.length < pageSize) break; // no further candidates — total is exact
    if (page === maxPages - 1) exactTotal = false; // capped: more candidates exist unevaluated
  }
  return { rows, total, exactTotal, hasMore: total > rows.length };
}
