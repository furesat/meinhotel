/* eslint-disable @typescript-eslint/no-explicit-any */
"use server";

// Read-only loader for the shared cancellation / no-show reason dialog. The
// dialog (components/front-office/status-transition-dialog) uses this to show
// the hotel's active reasons and whether a reason is mandatory, then submits
// through the existing hardened `changeReservationStatus` transition — the same
// path the reservation-detail page already uses, so every surface behaves
// identically and the database still enforces `pms_cancel_reason_required`.

import { getCurrentHotel, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { readCancellationPolicy } from "@/lib/front-office/reservation-defaults";

export type CancellationReasonOption = {
  id: string;
  code: string | null;
  name: string;
  reason_type: string | null;
};

export type CancellationReasonsResult = {
  reasons: CancellationReasonOption[];
  reasonRequired: boolean;
};

export async function loadCancellationReasons(): Promise<CancellationReasonsResult> {
  const user = await requireUser();
  const hotel = await getCurrentHotel(user.id);
  if (!hotel) return { reasons: [], reasonRequired: false };
  const supabase = await createClient();
  const result = await (supabase.from("reasons" as never) as any)
    .select("id, code, name, reason_type")
    .eq("hotel_id", hotel.id)
    .eq("is_active", true)
    .in("reason_type", ["cancellation", "no_show", "other"])
    .order("code");
  const reasons: CancellationReasonOption[] = Array.isArray(result?.data) ? result.data : [];
  const policy = readCancellationPolicy((hotel as { settings?: unknown }).settings);
  return { reasons, reasonRequired: policy.reasonRequired };
}
