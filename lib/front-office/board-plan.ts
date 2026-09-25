// Board type (Pansiyon) vs rate plan (Fiyat kodu): a rate plan prices one
// board — a "HB · Half Board" plan on a "BB" reservation bills the wrong
// package. Pure; the reservation actions resolve it before saving.

export type BoardPlanResolution =
  | { ok: true; boardTypeId: string | null }
  | { ok: false; planBoardTypeId: string; boardTypeId: string };

/**
 * No plan or a plan without a board: keep what was chosen. Plan with a board
 * and nothing chosen: take the plan's board. Both set and different: reject.
 */
export function resolveBoardForPlan(boardTypeId: string | null | undefined, planBoardTypeId: string | null | undefined): BoardPlanResolution {
  const chosen = boardTypeId || null;
  if (!planBoardTypeId) return { ok: true, boardTypeId: chosen };
  if (!chosen) return { ok: true, boardTypeId: planBoardTypeId };
  if (chosen === planBoardTypeId) return { ok: true, boardTypeId: chosen };
  return { ok: false, planBoardTypeId, boardTypeId: chosen };
}
