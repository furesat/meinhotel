import { createHash } from "node:crypto";

export type RateLimitDecision = {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
};

type RpcClient = {
  rpc: (name: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>;
};

function sha256(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

export function normalizePublicBookingIdentity(value: string) {
  return value.trim().toLowerCase().slice(0, 320);
}

export function publicBookingIdentityHash(parts: string[]) {
  return sha256(parts.map(normalizePublicBookingIdentity).join("\n"));
}

export function readClientAddress(headersLike: { get(name: string): string | null }) {
  const candidate =
    headersLike.get("x-vercel-forwarded-for") ??
    headersLike.get("x-forwarded-for") ??
    headersLike.get("x-real-ip") ??
    "unknown";

  const first = candidate.split(",", 1)[0]?.trim() || "unknown";
  // IPs are short, but cap forwarded input defensively so attackers cannot turn
  // the abuse-control key derivation into an unbounded-input sink.
  return first.slice(0, 128);
}

export async function consumePublicBookingRateLimit(
  db: RpcClient,
  input: {
    scope: string;
    identityParts: string[];
    limit: number;
    windowSeconds: number;
  },
): Promise<RateLimitDecision> {
  const keyHash = publicBookingIdentityHash(input.identityParts);
  const { data, error } = await db.rpc("consume_public_booking_rate_limit", {
    p_scope: input.scope,
    p_key_hash: keyHash,
    p_limit: input.limit,
    p_window_seconds: input.windowSeconds,
  });

  // Fail closed. This flow writes reservations through a service-role client;
  // if abuse protection cannot be evaluated, accepting the write would silently
  // remove the protection precisely during a database/configuration failure.
  if (error) return { allowed: false, remaining: 0, retryAfterSeconds: 60 };

  const row = Array.isArray(data) ? data[0] : data;
  if (!row || typeof row !== "object") return { allowed: false, remaining: 0, retryAfterSeconds: 60 };
  const candidate = row as Record<string, unknown>;
  return {
    allowed: candidate.allowed === true,
    remaining: Number.isFinite(Number(candidate.remaining)) ? Math.max(0, Number(candidate.remaining)) : 0,
    retryAfterSeconds: Number.isFinite(Number(candidate.retry_after_seconds))
      ? Math.max(0, Number(candidate.retry_after_seconds))
      : 60,
  };
}

export function isPublicBookingHoneypotTriggered(raw: Record<string, FormDataEntryValue>) {
  const value = raw.company_website;
  return typeof value === "string" && value.trim().length > 0;
}
