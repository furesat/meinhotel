// A browser tab opened before a new deploy still references the previous
// build: its lazily loaded JS chunks and server-action ids no longer exist on
// the server. The only cure is loading the page again (fresh HTML → fresh
// chunk and action ids). These helpers detect that case and reload ONCE per
// short window so a genuinely broken page cannot loop.

const STALE_PATTERNS = [
  /loading chunk [\w-]+ failed/i,
  /loading css chunk [\w-]+ failed/i,
  /chunkloaderror/i,
  /failed to fetch dynamically imported module/i,
  /importing a module script failed/i,
  /server action ["']?[0-9a-f]+["']? was not found on the server/i,
  /failed-to-find-server-action/i,
];

export function isStaleDeploymentError(error: unknown): boolean {
  const text =
    error instanceof Error
      ? `${error.name} ${error.message}`
      : typeof error === "string"
        ? error
        : "";
  return Boolean(text) && STALE_PATTERNS.some((pattern) => pattern.test(text));
}

const RELOAD_KEY = "meinhotel:stale-deploy-reload";
const RELOAD_WINDOW_MS = 60_000;

/** True when a reload attempt is allowed now (none in the last window). */
export function shouldReloadAfter(lastReloadAt: number | null, now: number): boolean {
  return lastReloadAt === null || !Number.isFinite(lastReloadAt) || now - lastReloadAt > RELOAD_WINDOW_MS;
}

/**
 * Reloads the page once when `error` comes from an outdated build.
 * Returns true when a reload was started (callers can skip their error UI).
 */
export function reloadIfStaleDeployment(error: unknown): boolean {
  if (typeof window === "undefined" || !isStaleDeploymentError(error)) return false;
  let last: number | null = null;
  try {
    const raw = window.sessionStorage.getItem(RELOAD_KEY);
    last = raw ? Number(raw) : null;
  } catch {
    // Storage blocked: still allow a single reload attempt below.
  }
  const now = Date.now();
  if (!shouldReloadAfter(last, now)) return false;
  try {
    window.sessionStorage.setItem(RELOAD_KEY, String(now));
  } catch {
    // Without storage we cannot guard against loops — do not reload.
    return false;
  }
  window.location.reload();
  return true;
}
