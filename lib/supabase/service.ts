import { createClient as createSupabaseClient, type SupabaseClient } from "@supabase/supabase-js";

// Service-role client for PUBLIC (unauthenticated) flows: the guest-facing
// booking page and the Google ARI feed. RLS stays member-only for everything
// else — this client bypasses it, so it must only ever be used inside
// server code that scopes every query to one hotel and validates its input.
// Returns null when SUPABASE_SERVICE_ROLE_KEY is not configured, so public
// features degrade to "online booking not enabled" instead of crashing.
export function createServiceClient(): SupabaseClient | null {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceKey) return null;
  return createSupabaseClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
