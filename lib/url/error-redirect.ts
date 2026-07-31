/**
 * Build a redirect URL that carries a message back to the page that triggered a
 * Server Action — `error=` for a failure, `notice=` for a confirmed success.
 *
 * `path` may already contain a query string (for example
 * "/reservations?selected=abc&tab=folio"). Naively appending "?error=" in that
 * case produces a malformed URL with two "?" — the browser then folds the error
 * into the previous param and the message is silently lost. Pick the correct
 * separator instead.
 */
function buildParamRedirect(path: string, key: "error" | "notice", message: string): string {
  // Split off a trailing fragment first. The query string must go BEFORE the
  // "#": anything after the hash is the fragment and is ignored by query
  // parsers, so appending "?error=" past it would silently drop the message.
  const [base, ...fragmentParts] = path.split("#");
  const fragment = fragmentParts.join("#");
  const separator = base.includes("?") ? "&" : "?";
  const withParam = `${base}${separator}${key}=${encodeURIComponent(message)}`;
  return fragment ? `${withParam}#${fragment}` : withParam;
}

export function buildErrorRedirect(path: string, message: string): string {
  return buildParamRedirect(path, "error", message);
}

/**
 * The success counterpart. Without it a successful posting is indistinguishable
 * from a silent no-op: the action redirects, the page re-renders and the
 * operator has no confirmation that a folio charge was actually created.
 */
export function buildNoticeRedirect(path: string, message: string): string {
  return buildParamRedirect(path, "notice", message);
}
