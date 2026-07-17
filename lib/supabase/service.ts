import { createClient as createSupabaseClient, type SupabaseClient } from "@supabase/supabase-js";

// Service-role client for tightly scoped server-only operations: public booking
// / Google ARI and provider-result fiscalization RPCs. RLS stays member-only
// for everything else — this client bypasses it and must never reach browser
// code or perform an unvalidated client-requested table write.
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
