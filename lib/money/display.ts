// User-facing money helpers.
//
// RULE: operators always type major currency units, never raw cents.
// Examples: "1" => 100 cents, "1,20" => 120 cents, "12.50" => 1250 cents.
// Database/storage can remain integer cents for accounting safety.

/** Parse a localized user-entered money amount into integer cents. */
export function parseMoneyDisplayToCents(value: unknown): number | undefined {
  if (typeof value !== "string") return undefined;
  const raw = value.trim();
  if (!raw) return undefined;

  // Keep digits, sign and separators only. Currency symbols/spaces are ignored.
  let cleaned = raw.replace(/[^\d,.-]/g, "");
  if (!cleaned) return undefined;

  const negative = cleaned.startsWith("-");
  cleaned = cleaned.replace(/-/g, "");
  if (!cleaned) return undefined;

  const comma = cleaned.lastIndexOf(",");
  const dot = cleaned.lastIndexOf(".");
  const lastSep = Math.max(comma, dot);

  let integerPart = cleaned;
  let decimalPart = "";

  if (lastSep >= 0) {
    const tail = cleaned.slice(lastSep + 1).replace(/\D/g, "");
    const before = cleaned.slice(0, lastSep).replace(/[.,]/g, "");

    // One/two trailing digits are cents. Three trailing digits are treated as
    // a thousands group (e.g. 1.234 => 1234.00), which matches hotel cash-entry
    // expectations and avoids interpreting 3 decimal places as money cents.
    //
    // ...but only when the leading group could BE a thousands group. A grouped
    // number never starts with a zero group, so "0,500" and "0.500" are 0,50 —
    // reading them as 500,00 overcharged a guest by three orders of magnitude.
    const firstGroup = cleaned.split(/[.,]/)[0] ?? "";
    const groupingPlausible = /^[1-9]\d{0,2}$/.test(firstGroup);

    if (tail.length > 0 && (tail.length <= 2 || !groupingPlausible)) {
      integerPart = before || "0";
      decimalPart = tail;
    } else {
      integerPart = cleaned.replace(/[.,]/g, "");
    }
  }

  integerPart = integerPart.replace(/\D/g, "") || "0";
  const major = Number.parseInt(integerPart, 10);
  const minor = decimalPart ? Number.parseInt(decimalPart.padEnd(2, "0").slice(0, 2), 10) : 0;
  if (!Number.isFinite(major) || !Number.isFinite(minor)) return undefined;

  const cents = major * 100 + minor;
  if (!Number.isSafeInteger(cents)) return undefined;
  return negative ? -cents : cents;
}

/** Format integer cents for editable money fields using two decimal places. */
export function formatCentsForMoneyInput(cents: unknown, decimalSeparator: "," | "." = ","): string {
  const numeric = typeof cents === "number" ? cents : Number(cents ?? 0);
  if (!Number.isFinite(numeric)) return "";
  const sign = numeric < 0 ? "-" : "";
  const abs = Math.abs(Math.round(numeric));
  const major = Math.floor(abs / 100);
  const minor = String(abs % 100).padStart(2, "0");
  return `${sign}${major}${decimalSeparator}${minor}`;
}
