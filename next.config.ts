import type { NextConfig } from "next";

// Applies to the PMS and to every hotel website. SAMEORIGIN / 'self' (not DENY):
// the PMS windows show its own screens in frames.
const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "Content-Security-Policy", value: "frame-ancestors 'self'; base-uri 'self'; object-src 'none'" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  { key: "Strict-Transport-Security", value: "max-age=31536000" },
];
// The address itself is the key to these pages: never index or pass it on.
const secretLinkHeaders = [
  { key: "Referrer-Policy", value: "no-referrer" },
  { key: "X-Robots-Tag", value: "noindex, nofollow" },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      ...["/checkin/:path*", "/owner/:path*", "/auth/:path*", "/api/:path*"].map((source) => ({ source, headers: secretLinkHeaders })),
    ];
  },
  experimental: {
    // Reuse client-side RSC payloads for recently visited routes so closing a
    // modal or hopping back to a screen is instant instead of a full server
    // round-trip. Server Actions still revalidate, and the operational screens
    // subscribe to Supabase realtime (router.refresh), so data stays live.
    staleTimes: {
      dynamic: 30,
      static: 180,
    },
  },
};

export default nextConfig;
