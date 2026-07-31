"use server";

// The ONE pricing-commit entry point for the UI. The form submits an INTENT only:
// which reservation, the explicitly chosen contract (optional), whether to
// confirm, and a free-stay approval reason. Every fact that determines money —
// dates, room type, occupancy, child ages, agency/contract/rate plan/board and
// the commercial configuration — is reloaded from the database inside this
// action, priced on the server, and persisted through the service-role-only RPC.
//
// Nothing the browser sends about nights, snapshots or amounts is read.

import { revalidatePath } from "next/cache";
import { getCurrentHotel, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getAppLanguage } from "@/lib/i18n";
import {
  reloadReservationPricingFacts,
  resolveServerQuote,
  commitServerQuote,
} from "@/server/reservation-pricing/commit";
import { checkPreviewAgreement, parsePreviewedTotal } from "@/lib/reservation-pricing/preview-guard";
import {
  commercialPricingMessage,
  safeCommercialMessage,
  type CommercialPricingErrorCode,
} from "@/lib/commercial-pricing/errors";

export type CommitPricingState = {
  ok: boolean;
  error?: string;
  code?: CommercialPricingErrorCode | "no_hotel" | "error";
  totalCents?: number;
  version?: number;
};

function s(formData: FormData, key: string): string {
  const v = formData.get(key);
  return typeof v === "string" ? v.trim() : "";
}

export async function commitReservationPricing(
  _prev: CommitPricingState,
  formData: FormData,
): Promise<CommitPricingState> {
  const lang = await getAppLanguage();
  try {
    const user = await requireUser();
    const hotel = await getCurrentHotel(user.id);
    if (!hotel) return { ok: false, code: "no_hotel", error: commercialPricingMessage("data_source_error", lang) };
    const reservationId = s(formData, "reservation_id");
    if (!reservationId) return { ok: false, code: "pricing_not_found", error: commercialPricingMessage("pricing_not_found", lang) };

    const supabase = await createClient();
    // Membership is enforced again inside the internal RPC (explicit actor).
    const facts = await reloadReservationPricingFacts(supabase, hotel.id, reservationId);
    if (!facts) return { ok: false, code: "pricing_not_found", error: commercialPricingMessage("pricing_not_found", lang) };

    // Intent only: an explicit contract choice and the free-stay approval reason.
    const contractId = s(formData, "contract_id") || null;
    const zeroPriceReason = s(formData, "zero_price_reason") || null;
    const pricingStatus = s(formData, "pricing_status") === "confirmed" ? "confirmed" : "draft";

    const resolved = await resolveServerQuote(supabase, hotel, facts, contractId);

    // The operator must be storing exactly the total they were SHOWN. The echoed
    // number is an assertion only — the money above was recomputed server-side.
    const agreement = checkPreviewAgreement(
      parsePreviewedTotal(s(formData, "previewed_total_cents")),
      resolved.payload.totalLocalCents,
    );
    if (!agreement.ok) {
      return { ok: false, code: "pricing_changed", error: commercialPricingMessage("pricing_changed", lang) };
    }

    // The version the operator confirmed against (optimistic concurrency); when
    // absent we use the freshly reloaded one.
    const submittedVersion = Number.parseInt(s(formData, "expected_version"), 10);
    const expectedVersion = Number.isFinite(submittedVersion) ? submittedVersion : facts.snapshotVersion;

    const committed = await commitServerQuote({
      actorId: user.id,
      hotelId: hotel.id,
      reservationId,
      expectedVersion,
      contractId,
      pricingStatus,
      zeroPriceReason,
      payload: resolved.payload,
    });
    if (!committed.ok) {
      return { ok: false, code: committed.code, error: commercialPricingMessage(committed.code, lang) };
    }

    revalidatePath("/reservations");
    revalidatePath("/reception");
    return { ok: true, totalCents: committed.totalCents, version: committed.version };
  } catch (error) {
    console.error("pms:commit-reservation-pricing-crashed", error);
    return { ok: false, code: "error", error: safeCommercialMessage(error, lang) };
  }
}
