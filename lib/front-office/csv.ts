// Safe CSV serialization for operator exports.
//
// Every exported cell passes through serializeCsvCell: guest names, e-mails,
// phone numbers, room numbers, status and channel values are user-controlled
// and MUST be neutralized against spreadsheet formula injection (=, +, -, @)
// and properly quoted so delimiters, quotes and line breaks survive as data.
// No caller may join raw values into a CSV line.

/**
 * Serialize one CSV cell:
 * 1. null/undefined → empty string;
 * 2. everything else → String(value);
 * 3. a first meaningful character of = + - @ (after any leading whitespace or
 *    control characters, incl. tab/CR/LF) is neutralized with a leading ';
 * 4. every double quote is doubled and the whole cell is wrapped in quotes,
 *    so semicolons, commas and newlines are preserved as data.
 */
export function serializeCsvCell(value: unknown): string {
  let text = value == null ? "" : String(value);
  // Never whitelist "safe-looking" formulas — any leading =,+,-,@ is quoted.
  if (/^[\s\u0000-\u001f]*[=+\-@]/.test(text)) {
    text = `'${text}`;
  }
  return `"${text.replace(/"/g, '""')}"`;
}

/** Serialize one row of cells with the given delimiter (default ;). */
export function serializeCsvRow(values: unknown[], delimiter = ";"): string {
  return values.map(serializeCsvCell).join(delimiter);
}

/** Build a complete CSV document (header + rows), CRLF-free \n line endings. */
export function buildCsvContent(
  header: unknown[],
  rows: unknown[][],
  delimiter = ";",
): string {
  return [serializeCsvRow(header, delimiter), ...rows.map((row) => serializeCsvRow(row, delimiter))].join("\n");
}
