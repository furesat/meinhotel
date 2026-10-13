// Netlify Scheduled Function: once an hour, ask the app to run the
// Ferienwohnungen job (iCal channel sync + turnover cleaning plan).
// The bearer token is an HMAC of SUPABASE_SERVICE_ROLE_KEY (see
// lib/vacation-rentals/cron.ts), so no extra secret has to be configured.
import { createHmac } from "node:crypto";

const vrSync = async () => {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const base = (process.env.NEXT_PUBLIC_SITE_URL || process.env.URL || "").replace(/\/$/, "");
  if (!key || !base) return new Response("vr-sync: not configured", { status: 200 });
  const token = createHmac("sha256", key).update("meinhotel:vr-cron:v1").digest("hex");
  const response = await fetch(`${base}/api/cron/vr-sync`, { method: "POST", headers: { authorization: `Bearer ${token}` } });
  const body = await response.text();
  console.log(`vr-sync ${response.status} ${body.slice(0, 500)}`);
  return new Response(body, { status: response.ok ? 200 : 502 });
};

export default vrSync;

// Hourly, not every 15 minutes: each run costs two function invocations on the
// Netlify free plan, and channel calendars (Airbnb/Booking iCal) refresh
// hourly on their side anyway. Everything the job does is idempotent.
export const config = { schedule: "@hourly" };
