import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { inferMenuContext } from "@/lib/system-error-logging";

function text(value: unknown, fallback = "") {
  return typeof value === "string" ? value : fallback;
}

function pathFromUrl(value: string) {
  if (!value) return "";
  try {
    const url = new URL(value);
    return `${url.pathname}${url.search}`;
  } catch {
    return "";
  }
}

export async function POST(request: Request) {
  const payload = await request.json().catch(() => ({}));
  const supabase = await createClient();
  const referer = request.headers.get("referer") ?? "";
  const userAgent = request.headers.get("user-agent") ?? "";
  const routePath = text(payload.route_path) || pathFromUrl(referer);
  const menuContext = text(payload.menu_context) || (routePath ? inferMenuContext(routePath.split("?")[0] ?? routePath) : "");

  const { error } = await supabase.rpc("log_system_error", {
    p_error_type: text(payload.error_type, "API_ERROR"),
    p_message: text(payload.message, "Unknown system error"),
    p_stack_trace: text(payload.stack_trace) || null,
    p_component_context: text(payload.component_context) || null,
    p_page_url: text(payload.page_url) || referer || null,
    p_route_path: routePath || null,
    p_menu_context: menuContext || null,
    p_user_agent: text(payload.user_agent) || userAgent || null,
  });

  if (error) {
    return NextResponse.json({ ok: false }, { status: 202 });
  }

  return NextResponse.json({ ok: true });
}
