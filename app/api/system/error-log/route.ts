import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

function text(value: unknown, fallback = "") {
  return typeof value === "string" ? value : fallback;
}

export async function POST(request: Request) {
  const payload = await request.json().catch(() => ({}));
  const supabase = await createClient();

  const { error } = await supabase.rpc("log_system_error", {
    p_error_type: text(payload.error_type, "API_ERROR"),
    p_message: text(payload.message, "Unknown system error"),
    p_stack_trace: text(payload.stack_trace) || null,
    p_component_context: text(payload.component_context) || null,
  });

  if (error) {
    return NextResponse.json({ ok: false }, { status: 202 });
  }

  return NextResponse.json({ ok: true });
}
