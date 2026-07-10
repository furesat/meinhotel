import { NextResponse, type NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/middleware";

export async function middleware(request: NextRequest) {
  const pathname = request.nextUrl.pathname;

  const isLogin = pathname.startsWith("/login");
  const isAuthCallback = pathname.startsWith("/auth/confirm");
  // Guest-facing marketing page, booking engine + Google ARI feed are public by design.
  const isPublic = pathname === "/" || pathname.startsWith("/book") || pathname.startsWith("/api/google/ari");

  if (isPublic) return NextResponse.next({ request });

  const { supabaseResponse, user } = await updateSession(request);

  if (!user && !isLogin && !isAuthCallback) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.searchParams.set("next", pathname);
    return NextResponse.redirect(url);
  }

  if (user && isLogin) {
    const url = request.nextUrl.clone();
    url.pathname = "/dashboard";
    url.search = "";
    return NextResponse.redirect(url);
  }

  return supabaseResponse;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};
