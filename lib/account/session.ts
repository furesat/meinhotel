// Pure helpers for the sign-in and account flows.

/** Accounts created from now on; existing shorter passwords keep working. */
export const MIN_PASSWORD_LENGTH = 10;
/** A mail link lets its owner set a password without knowing the old one, but not for the rest of the day. */
export const MAIL_LINK_PASSWORD_WINDOW_SECONDS = 60 * 60;

/**
 * Only paths on this site. `//evil.example`, `/\evil.example`, absolute URLs and
 * control characters would send the user to someone else's page right after
 * signing in.
 */
export function safeNextPath(value: string | null | undefined, fallback = "/dashboard"): string {
  if (!value || !value.startsWith("/") || value.startsWith("//")) return fallback;
  if (/[\\\u0000-\u001f\u007f]/.test(value)) return fallback;
  const base = "https://pms.invalid";
  const url = URL.canParse(value, base) ? new URL(value, base) : null;
  if (!url || url.origin !== base) return fallback;
  if (/^\/(login|register|auth)(\/|$)/.test(url.pathname)) return fallback;
  return `${url.pathname}${url.search}${url.hash}`;
}

type AmrEntry = { method?: unknown; timestamp?: unknown };

function readPayload(accessToken: string): Record<string, unknown> | null {
  const part = accessToken.split(".")[1];
  if (!part) return null;
  try {
    const parsed: unknown = JSON.parse(Buffer.from(part, "base64url").toString("utf8"));
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/**
 * True when this session was opened with a link from the user's own mailbox a
 * short while ago. Only then may a new password be set without the old one:
 * otherwise anyone at an unlocked reception PC could take over the account.
 * The token must already have been verified (auth.getUser()).
 */
export function openedByMailLink(accessToken: string | null | undefined, nowSeconds = Math.floor(Date.now() / 1000)): boolean {
  const amr = accessToken ? readPayload(accessToken)?.amr : null;
  if (!Array.isArray(amr) || amr.length === 0) return false;
  const entries = amr as AmrEntry[];
  if (entries.some((entry) => entry?.method === "password")) return false;
  return entries.some((entry) => {
    const age = nowSeconds - Number(entry?.timestamp);
    return (entry?.method === "otp" || entry?.method === "invite" || entry?.method === "recovery") && age >= -60 && age <= MAIL_LINK_PASSWORD_WINDOW_SECONDS;
  });
}

export type AccountLinkType = "signup" | "recovery" | "invite";

export function isAccountLinkType(value: unknown): value is AccountLinkType {
  return value === "signup" || value === "recovery" || value === "invite";
}

export function accountLinkUrl(siteUrl: string, type: AccountLinkType, tokenHash: string): string {
  const url = new URL("/auth/open", siteUrl);
  url.searchParams.set("type", type);
  url.searchParams.set("token_hash", tokenHash);
  return url.toString();
}
