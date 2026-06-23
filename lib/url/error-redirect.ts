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
  const separator = path.includes("?") ? "&" : "?";
  return `${path}${separator}error=${encodeURIComponent(message)}`;
}
