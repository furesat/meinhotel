/**
 * Build a redirect URL that carries an `error` query param back to the page that
 * triggered a failed Server Action.
 *
 * `path` may already contain a query string (for example
 * "/reservations?selected=abc&tab=folio"). Naively appending "?error=" in that
 * case produces a malformed URL with two "?" — the browser then folds the error
 * into the previous param and the message is silently lost. Pick the correct
 * separator instead.
 */
export function buildErrorRedirect(path: string, message: string): string {
  // Split off a trailing fragment first. The query string must go BEFORE the
  // "#": anything after the hash is the fragment and is ignored by query
  // parsers, so appending "?error=" past it would silently drop the message.
  const [base, ...fragmentParts] = path.split("#");
  const fragment = fragmentParts.join("#");
  const separator = base.includes("?") ? "&" : "?";
  const withError = `${base}${separator}error=${encodeURIComponent(message)}`;
  return fragment ? `${withError}#${fragment}` : withError;
}
