import type { NextConfig } from "next";

const nextConfig: NextConfig = {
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
