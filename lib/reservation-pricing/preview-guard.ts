// Preview↔commit agreement guard.
//
// The operator confirms a price they were SHOWN. Between the preview and the
// commit the inputs (or the commercial configuration) can move, which would
// silently save a different number than the one on screen. The browser therefore
// echoes back the total it displayed — NOT as a source of truth (the server
// recomputes the money regardless) but as an assertion: if the server's own
// recomputation disagrees, the commit is rejected and the operator re-confirms.
//
// Pure so the comparison rule is unit-testable and identical everywhere.

export type PreviewAgreement =
  | { ok: true }
  | { ok: false; previewedTotalCents: number; computedTotalCents: number };

/**
 * Compare the previewed total with the server-computed total. A missing/blank
 * echo means "no preview was shown" and is accepted (the server total stands);
 * any present-but-different value is a mismatch.
 */
export function checkPreviewAgreement(
  previewedTotalCents: number | null | undefined,
  computedTotalCents: number,
): PreviewAgreement {
  if (previewedTotalCents == null || !Number.isFinite(previewedTotalCents)) return { ok: true };
  if (previewedTotalCents === computedTotalCents) return { ok: true };
  return { ok: false, previewedTotalCents, computedTotalCents };
}

/** Parse the echoed preview total from a form value; invalid text → no echo. */
export function parsePreviewedTotal(raw: string | null | undefined): number | null {
  const text = (raw ?? "").trim();
  if (!text) return null;
  const value = Number.parseInt(text, 10);
  return Number.isFinite(value) && value >= 0 ? value : null;
}
