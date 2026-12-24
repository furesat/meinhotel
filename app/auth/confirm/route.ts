import { type NextRequest, NextResponse } from "next/server";
import { isAccountLinkType, safeNextPath } from "@/lib/account/session";
import { createClient } from "@/lib/supabase/server";

// Target of the links in Supabase's own e-mails (used while no mail provider is
// configured): a one-time token, or a code to exchange for the session.
export async function GET(request: NextRequest) {
  const { searchParams, origin } = new URL(request.url);
  const tokenHash = searchParams.get("token_hash");
  const code = searchParams.get("code");
  const type = searchParams.get("type");
  const next = safeNextPath(searchParams.get("next"), type === "recovery" || type === "invite" ? "/account/password" : "/dashboard");

  const supabase = await createClient();
  if (tokenHash && (isAccountLinkType(type) || type === "email" || type === "email_change" || type === "magiclink")) {
    const { error } = await supabase.auth.verifyOtp({ type, token_hash: tokenHash });
    if (!error) return NextResponse.redirect(new URL(next, origin));
  } else if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) return NextResponse.redirect(new URL(next, origin));
  }

  return NextResponse.redirect(new URL("/login?error=linkInvalid", origin));
}
