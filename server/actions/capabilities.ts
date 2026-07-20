/* eslint-disable @typescript-eslint/no-explicit-any */
"use server";

// Server-side front-office capability probe. Calls the narrowly-scoped read-only
// `front_office_capabilities()` RPC (added by the role-authorization migration),
// which inspects the ACTUAL required objects/signatures — never the migration
// history table. If the RPC itself is missing (nothing migrated), we fail closed
// to FALLBACK_CAPABILITIES so features stay disabled rather than silently
// downgrading to unsafe direct writes.

import { createClient } from "@/lib/supabase/server";
import {
  FALLBACK_CAPABILITIES,
  parseCapabilities,
  type FrontOfficeCapabilities,
} from "@/lib/front-office/capabilities";

export async function getFrontOfficeCapabilities(): Promise<FrontOfficeCapabilities> {
  try {
    const supabase = await createClient();
    const { data, error } = await (supabase as any).rpc("front_office_capabilities");
    if (error || data == null) return FALLBACK_CAPABILITIES;
    return parseCapabilities(data);
  } catch {
    return FALLBACK_CAPABILITIES;
  }
}
