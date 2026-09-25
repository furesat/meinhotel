// A channel's iCal link is user input that the server fetches: it must never
// reach the database, the metadata service or the internal network (SSRF).

export type FeedUrlError = "invalid" | "not_https" | "credentials" | "host_not_allowed" | "too_long";

const PRIVATE_V4: [number, number][] = [
  [0x0a000000, 8], // 10.0.0.0/8
  [0x7f000000, 8], // 127.0.0.0/8
  [0xa9fe0000, 16], // 169.254.0.0/16 (metadata)
  [0xac100000, 12], // 172.16.0.0/12
  [0xc0a80000, 16], // 192.168.0.0/16
  [0x64400000, 10], // 100.64.0.0/10 (CGNAT)
  [0x00000000, 8], // 0.0.0.0/8
];

/** True for loopback, private, link-local, CGNAT or unspecified addresses (v4 and v6). */
export function isPrivateAddress(address: string): boolean {
  const a = address.trim().toLowerCase().replace(/^\[|\]$/g, "");
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(a.replace(/^::ffff:/, ""));
  if (v4) {
    const parts = v4.slice(1).map(Number);
    if (parts.some((p) => p > 255)) return true;
    const n = ((parts[0] << 24) >>> 0) + (parts[1] << 16) + (parts[2] << 8) + parts[3];
    return PRIVATE_V4.some(([base, bits]) => (n >>> (32 - bits)) === (base >>> (32 - bits)));
  }
  if (a.includes(":")) {
    return a === "::" || a === "::1" || a.startsWith("fc") || a.startsWith("fd") || a.startsWith("fe8") || a.startsWith("fe9") || a.startsWith("fea") || a.startsWith("feb");
  }
  return false;
}

/** Static checks on a feed URL (the server additionally checks the resolved IPs). */
export function validateFeedUrl(raw: string): { ok: true; url: URL } | { ok: false; error: FeedUrlError } {
  const value = raw.trim();
  if (value.length > 2000) return { ok: false, error: "too_long" };
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return { ok: false, error: "invalid" };
  }
  if (url.protocol !== "https:") return { ok: false, error: "not_https" };
  if (url.username || url.password) return { ok: false, error: "credentials" };
  const host = url.hostname.toLowerCase();
  if (!host.includes(".") || host === "localhost" || host.endsWith(".localhost") || host.endsWith(".internal") || host.endsWith(".local") || isPrivateAddress(host)) {
    return { ok: false, error: "host_not_allowed" };
  }
  if (url.port && url.port !== "443") return { ok: false, error: "host_not_allowed" };
  return { ok: true, url };
}
