// Pure data-grid selection semantics for the Reservations Center.
//
// Kept framework-free so the exact click/Ctrl/Shift/right-click rules are unit
// tested: components dispatch events into these reducers and NEVER interpret
// modifier keys themselves. Right-click resolution returns the EXPLICIT target
// ids for the context menu, so a command can never read a stale selection.

export type TableSelectionState = {
  selected: string[];
  /** Range anchor for Shift-click (last plain/ctrl-clicked row). */
  anchor: string | null;
};

export const EMPTY_SELECTION: TableSelectionState = { selected: [], anchor: null };

export function isSelected(state: TableSelectionState, id: string): boolean {
  return state.selected.includes(id);
}

/**
 * Plain click selects exactly the row. Ctrl/Cmd toggles it. Shift selects the
 * contiguous range between the anchor and the row (in visible order).
 */
export function applyRowClick(
  state: TableSelectionState,
  id: string,
  orderedIds: string[],
  modifiers: { ctrl?: boolean; shift?: boolean } = {},
): TableSelectionState {
  if (modifiers.shift && state.anchor && orderedIds.includes(state.anchor)) {
    const a = orderedIds.indexOf(state.anchor);
    const b = orderedIds.indexOf(id);
    if (b === -1) return state;
    const [from, to] = a <= b ? [a, b] : [b, a];
    const range = orderedIds.slice(from, to + 1);
    // Shift extends from the anchor; the anchor itself stays for further ranges.
    return { selected: range, anchor: state.anchor };
  }
  if (modifiers.ctrl) {
    const selected = state.selected.includes(id)
      ? state.selected.filter((x) => x !== id)
      : [...state.selected, id];
    return { selected, anchor: id };
  }
  return { selected: [id], anchor: id };
}

/** Checkbox toggle: adds/removes without touching the rest of the selection. */
export function applyCheckboxToggle(
  state: TableSelectionState,
  id: string,
): TableSelectionState {
  const selected = state.selected.includes(id)
    ? state.selected.filter((x) => x !== id)
    : [...state.selected, id];
  return { selected, anchor: id };
}

/**
 * Right-click resolution: when the clicked row is already part of a
 * multi-selection the selection is PRESERVED and the menu targets all of it;
 * otherwise the clicked row becomes the sole selection and sole target.
 */
export function applyRightClick(
  state: TableSelectionState,
  id: string,
): { state: TableSelectionState; targetIds: string[] } {
  if (state.selected.length > 1 && state.selected.includes(id)) {
    return { state, targetIds: [...state.selected] };
  }
  return { state: { selected: [id], anchor: id }, targetIds: [id] };
}

/** Header checkbox: select all visible rows, or clear them when all selected. */
export function applySelectAllVisible(
  state: TableSelectionState,
  visibleIds: string[],
): TableSelectionState {
  const allSelected = visibleIds.length > 0 && visibleIds.every((id) => state.selected.includes(id));
  if (allSelected) {
    return { selected: state.selected.filter((id) => !visibleIds.includes(id)), anchor: null };
  }
  return { selected: Array.from(new Set([...state.selected, ...visibleIds])), anchor: state.anchor };
}

/** Drop selections that no longer exist in the current row set. */
export function pruneSelection(
  state: TableSelectionState,
  existingIds: Set<string>,
): TableSelectionState {
  const selected = state.selected.filter((id) => existingIds.has(id));
  if (selected.length === state.selected.length) return state;
  return { selected, anchor: state.anchor && existingIds.has(state.anchor) ? state.anchor : null };
}
