/**
 * True when a server action answered with `redirect()`. Next.js has already
 * moved to the new address by then; the rejection only exists so that an error
 * boundary can remount the page. A caller that wants to keep its own state
 * (typed values, an open dialog) swallows exactly this error and nothing else.
 */
export function isServerRedirect(error: unknown): boolean {
  const digest = (error as { digest?: unknown } | null | undefined)?.digest;
  return typeof digest === "string" && digest.startsWith("NEXT_REDIRECT");
}
