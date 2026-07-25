// Canonical guest-selection model for the reception reservation flow.
//
// Identity is ALWAYS the guest id — the visible label is presentation only and
// is never parsed back into an identity. A guest is "selected" if and only if a
// SelectedGuest object with a non-empty id for the current hotel exists; the
// display name can never drift apart from the id because both live in the same
// object and are replaced atomically.
//
// Pure module (no React, no Supabase) so the matching, normalization and
// safeguard rules are unit-testable.

export type SelectedGuest = {
  id: string;
  hotelId: string;
  firstName: string | null;
  lastName: string | null;
  companyName: string | null;
  email: string | null;
  phone: string | null;
  city: string | null;
  /** ISO nationality of the guest profile (prefills an occupant slot's field). */
  nationality: string | null;
  /** ISO date of birth of the guest profile (prefills a child slot's DOB and
   *  lets the age-at-check-in be derived without a fresh profile fetch). */
  dateOfBirth: string | null;
  displayName: string;
};

export type GuestSearchRow = {
  id: string;
  hotel_id?: string | null;
  first_name: string | null;
  last_name: string | null;
  company_name?: string | null;
  email: string | null;
  phone: string | null;
  city?: string | null;
  nationality?: string | null;
  date_of_birth?: string | null;
};

export function guestDisplayName(guest: {
  first_name?: string | null;
  last_name?: string | null;
  company_name?: string | null;
  email?: string | null;
}): string {
  const person = `${guest.first_name?.trim() ?? ""} ${guest.last_name?.trim() ?? ""}`.trim();
  return person || guest.company_name?.trim() || guest.email?.trim() || "Misafir";
}

/** Secondary line that lets the receptionist tell two same-name guests apart. */
export function guestSecondaryLine(guest: {
  email?: string | null;
  phone?: string | null;
  city?: string | null;
}): string {
  return [guest.email?.trim(), guest.phone?.trim(), guest.city?.trim()]
    .filter((part): part is string => Boolean(part))
    .join(" · ");
}

/** Normalize a DB row into the canonical selection object (atomic label+id). */
export function toSelectedGuest(row: GuestSearchRow, hotelId: string): SelectedGuest {
  return {
    id: row.id,
    hotelId: row.hotel_id ?? hotelId,
    firstName: row.first_name?.trim() || null,
    lastName: row.last_name?.trim() || null,
    companyName: row.company_name?.trim() || null,
    email: row.email?.trim() || null,
    phone: row.phone?.trim() || null,
    city: row.city?.trim() || null,
    nationality: row.nationality?.trim() || null,
    dateOfBirth: row.date_of_birth?.trim() || null,
    displayName: guestDisplayName(row),
  };
}

/**
 * Search normalization for Turkish + German text: locale lowercase (İ→i, I→ı),
 * diacritic folding (ö→o, ü→u, ä→a, ç→c …), dotless-ı folding and whitespace
 * collapsing, so "MÜLLER" matches "muller" and "IŞIK" matches "isik".
 */
export function normalizeSearchText(value: string): string {
  return (value ?? "")
    .toLocaleLowerCase("tr")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/ı/g, "i")
    .replace(/ß/g, "ss")
    .replace(/\s+/g, " ")
    .trim();
}

function digitsOf(value: string | null | undefined): string {
  return (value ?? "").replace(/\D+/g, "");
}

/**
 * Client-side guest filtering across first/last/full name, company, e-mail and
 * phone. Every whitespace-separated token must match somewhere (AND), phones
 * match on digits only, results are deduplicated by id and name-prefix matches
 * rank first. Never matches on the rendered label alone — rows keep their id.
 */
export function filterGuests<T extends GuestSearchRow>(
  guests: T[],
  query: string,
  limit = 8,
): T[] {
  const tokens = normalizeSearchText(query).split(" ").filter(Boolean);
  if (!tokens.length) return [];
  const seen = new Set<string>();
  const ranked: { guest: T; rank: number }[] = [];
  for (const guest of guests) {
    if (!guest.id || seen.has(guest.id)) continue;
    const name = normalizeSearchText(
      `${guest.first_name ?? ""} ${guest.last_name ?? ""} ${guest.company_name ?? ""}`,
    );
    const haystack = `${name} ${normalizeSearchText(guest.email ?? "")}`;
    const phoneDigits = digitsOf(guest.phone);
    const matchesAll = tokens.every((token) => {
      if (haystack.includes(token)) return true;
      const tokenDigits = digitsOf(token);
      return tokenDigits.length >= 3 && phoneDigits.includes(tokenDigits);
    });
    if (!matchesAll) continue;
    seen.add(guest.id);
    const prefix = name.startsWith(tokens[0]) ||
      name.split(" ").some((word) => word.startsWith(tokens[0]));
    ranked.push({ guest, rank: prefix ? 0 : 1 });
  }
  return ranked
    .sort((a, b) => a.rank - b.rank || guestDisplayName(a.guest).localeCompare(guestDisplayName(b.guest), "tr"))
    .slice(0, limit)
    .map((entry) => entry.guest);
}

/**
 * Merge locally cached rows with fresher server search results. Server rows win
 * on id collision (they are complete and current); order is server-first.
 */
export function mergeGuestResults<T extends GuestSearchRow>(server: T[], local: T[]): T[] {
  const out: T[] = [];
  const seen = new Set<string>();
  for (const row of [...server, ...local]) {
    if (!row.id || seen.has(row.id)) continue;
    seen.add(row.id);
    out.push(row);
  }
  return out;
}

/**
 * Monotonic request guard: results from a superseded request are dropped so a
 * slow response can never overwrite the results of a newer query.
 */
export function createStaleGuard(): { next: () => number; isCurrent: (id: number) => boolean } {
  let latest = 0;
  return {
    next: () => ++latest,
    isCurrent: (id: number) => id === latest,
  };
}

/**
 * Runtime safeguard for the canonical model: a guest counts as selected ONLY
 * with a non-empty id belonging to the current hotel. Returns a machine token
 * ("missing" | "cross_hotel") or null when the selection is valid.
 */
export function guestSelectionProblem(
  guest: SelectedGuest | null,
  hotelId: string,
): "missing" | "cross_hotel" | null {
  if (!guest || !guest.id.trim()) return "missing";
  if (guest.hotelId !== hotelId) return "cross_hotel";
  return null;
}
