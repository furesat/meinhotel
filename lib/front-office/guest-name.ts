/**
 * Pure guest-name helpers shared by reservation flows.
 *
 * Reservations can be opened from anywhere with just a name: the receptionist
 * types "Ad Soyad" (or "Soyad, Ad") and the server resolves it to a guest
 * record. Keeping the parsing here (framework-agnostic, no Supabase) lets both
 * the reception workspace and the classic reservation actions share one rule.
 */
export type ParsedGuestName = { firstName: string; lastName: string };

export function parseGuestName(value: string): ParsedGuestName {
  const raw = (value ?? "").trim();
  if (!raw) return { firstName: "", lastName: "" };
  if (raw.includes(",")) {
    const [first, ...rest] = raw.split(",");
    return { firstName: first.trim(), lastName: rest.join(",").trim() };
  }
  const parts = raw.split(/\s+/).filter(Boolean);
  return { firstName: parts[0] ?? "", lastName: parts.slice(1).join(" ") };
}

export function hasGuestName(name: ParsedGuestName): boolean {
  return Boolean(name.firstName || name.lastName);
}
