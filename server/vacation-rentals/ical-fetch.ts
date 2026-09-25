import { lookup } from "node:dns/promises";
import { isPrivateAddress, validateFeedUrl } from "@/lib/vacation-rentals/feed-url";

const MAX_BYTES = 2 * 1024 * 1024;
const TIMEOUT_MS = 10_000;
const MAX_REDIRECTS = 3;

export type FeedFetchResult = { ok: true; text: string } | { ok: false; error: string };

/**
 * Fetch a channel's iCal feed without becoming an SSRF proxy: https only,
 * every hop's host must resolve exclusively to public addresses, redirects
 * are followed manually and re-validated, 10 s timeout, 2 MB cap.
 */
export async function fetchIcalFeed(rawUrl: string, timeoutMs = TIMEOUT_MS): Promise<FeedFetchResult> {
  let target = rawUrl;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    const checked = validateFeedUrl(target);
    if (!checked.ok) return { ok: false, error: `url_${checked.error}` };
    try {
      const addresses = await lookup(checked.url.hostname, { all: true });
      if (!addresses.length || addresses.some((a) => isPrivateAddress(a.address))) return { ok: false, error: "url_host_not_allowed" };
    } catch {
      return { ok: false, error: "dns_failed" };
    }
    let response: Response;
    try {
      response = await fetch(checked.url, {
        redirect: "manual",
        signal: AbortSignal.timeout(timeoutMs),
        headers: { accept: "text/calendar, text/plain;q=0.9, */*;q=0.1", "user-agent": "MeinHotel-iCal/1.0" },
      });
    } catch {
      return { ok: false, error: "fetch_failed" };
    }
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      if (!location) return { ok: false, error: "bad_redirect" };
      target = new URL(location, checked.url).toString();
      continue;
    }
    if (!response.ok) return { ok: false, error: `http_${response.status}` };
    const declared = Number(response.headers.get("content-length") ?? "0");
    if (declared > MAX_BYTES) return { ok: false, error: "too_large" };
    const buffer = await response.arrayBuffer();
    if (buffer.byteLength > MAX_BYTES) return { ok: false, error: "too_large" };
    const text = new TextDecoder("utf-8").decode(buffer);
    if (!/BEGIN:VCALENDAR/i.test(text)) return { ok: false, error: "not_icalendar" };
    return { ok: true, text };
  }
  return { ok: false, error: "too_many_redirects" };
}
