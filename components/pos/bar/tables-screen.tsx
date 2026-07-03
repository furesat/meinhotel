"use client";

// Masalar screen — two clearly separated modes.
//
// Service mode: area tabs + status legend + read-only floor map + selected
// table detail panel (open order, room charge, payments) + quick product
// strip. No drag/resize handles can appear here.
//
// Layout edit mode: a small architectural floor planner. The floor is a
// fixed-size "world" (1040×640 world px) rendered inside an internally
// scrolling, zoomable viewport, so the POS shell never overflows
// horizontally. Tables, walls, dividers, zones and labels are dragged with
// the pointer, resized from corner handles (rotation-aware, opposite corner
// stays anchored) and rotated with a dedicated handle above the object. The
// right panel becomes a property inspector; every change is a local draft
// with undo/redo until "Yerleşimi Kaydet" persists it per hotel.

import { type CSSProperties, type PointerEvent as ReactPointerEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import type {
  BarPosFloorElement,
  BarPosFloorElementKind,
  BarPosFloorElementStyle,
  BarPosFloorLayout,
  BarPosTable,
  BarPosTableArea,
  BarPosTableShape,
  BarPosZoneTone,
} from "@/lib/pos/bar-types";
import { checkTotalsOf, type BarPosController } from "@/components/pos/bar/bar-pos-app";
import { PosBadge, PosButton, PosCard, PosChip, PosDot, PosRow } from "@/components/pos/bar/primitives";
import { PosIcon } from "@/components/pos/bar/icons";
import { ProductCard } from "@/components/pos/bar/order-screen";

type TableStatus = "free" | "occupied" | "bill";

const STATUS_STYLE: Record<TableStatus, { ring: string; text: string; tone: "green" | "red" | "amber" }> = {
  free: { ring: "border-[rgba(57,182,122,0.55)]", text: "text-[var(--pos-green)]", tone: "green" },
  occupied: { ring: "border-[rgba(224,119,106,0.6)]", text: "text-[var(--pos-red)]", tone: "red" },
  bill: { ring: "border-[rgba(229,169,61,0.65)]", text: "text-[var(--pos-amber)]", tone: "amber" },
};

const AREAS: BarPosTableArea[] = ["salon", "terrace", "vip", "bar"];
const SHAPES: BarPosTableShape[] = ["round", "square", "rectangle", "banquet", "oval", "highTop", "sofa", "booth"];

// ---- World geometry ---------------------------------------------------------
// Objects store x/y/w/h as percentages of a fixed logical floor ("world").
// The world is rendered at WORLD_W×WORLD_H px and scaled via CSS transform,
// so pointer math, snapping and minimum sizes are done in world px.

const WORLD_W = 1040;
const WORLD_H = 640;
const SNAP_PX = 20;
const FIT_MARGIN = 56;

const pxW = (pct: number) => (pct * WORLD_W) / 100;
const pxH = (pct: number) => (pct * WORLD_H) / 100;
const pctW = (px: number) => (px * 100) / WORLD_W;
const pctH = (px: number) => (px * 100) / WORLD_H;

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}

function snapValue(px: number, enabled: boolean) {
  return enabled ? Math.round(px / SNAP_PX) * SNAP_PX : px;
}

function normalizeAngle(deg: number) {
  let a = ((deg + 180) % 360 + 360) % 360 - 180;
  if (a === -180) a = 180;
  return Math.round(a);
}

function uid(prefix: string) {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

// ---- Shape catalog ----------------------------------------------------------

const SHAPE_PRESETS: Record<BarPosTableShape, { w: number; h: number }> = {
  round: { w: 120, h: 120 },
  square: { w: 112, h: 112 },
  rectangle: { w: 160, h: 104 },
  banquet: { w: 240, h: 88 },
  oval: { w: 176, h: 112 },
  highTop: { w: 76, h: 76 },
  sofa: { w: 200, h: 104 },
  booth: { w: 216, h: 96 },
};

/** shapes that keep a 1:1 px aspect while resizing */
const LOCKED_SHAPES = new Set<BarPosTableShape>(["round", "square", "highTop"]);
const NO_CHAIR_SHAPES = new Set<BarPosTableShape>(["sofa", "booth"]);

function tableRadiusClass(shape: BarPosTableShape) {
  if (shape === "round" || shape === "highTop" || shape === "oval") return "rounded-full";
  if (shape === "sofa") return "rounded-[1.8rem]";
  if (shape === "booth") return "rounded-t-[1.4rem] rounded-b-lg";
  if (shape === "banquet") return "rounded-lg";
  return "rounded-xl";
}

function tableMinPx(shape: BarPosTableShape) {
  if (LOCKED_SHAPES.has(shape)) return { w: 48, h: 48 };
  if (shape === "banquet" || shape === "sofa" || shape === "booth") return { w: 88, h: 44 };
  return { w: 56, h: 44 };
}

const TABLE_MAX_W_PX = WORLD_W * 0.72;
const TABLE_MAX_H_PX = WORLD_H * 0.72;

function elementSizeRules(kind: BarPosFloorElementKind) {
  if (kind === "wall") return { minW: 30, minH: 6, maxW: WORLD_W, maxH: 64 };
  if (kind === "divider") return { minW: 30, minH: 4, maxW: WORLD_W, maxH: 40 };
  if (kind === "zone") return { minW: 96, minH: 72, maxW: WORLD_W, maxH: WORLD_H };
  return { minW: 40, minH: 24, maxW: WORLD_W, maxH: 160 }; // label
}

const TONE_RGB: Record<BarPosZoneTone, string> = {
  gold: "214,168,82",
  green: "57,182,122",
  purple: "169,143,227",
  rose: "224,119,106",
  slate: "148,148,160",
};
const ZONE_TONES: BarPosZoneTone[] = ["gold", "green", "purple", "rose", "slate"];

// ---- Drag session -----------------------------------------------------------

type FloorObjectKind = "table" | "element";
type ResizeHandle = "nw" | "ne" | "sw" | "se" | "n" | "e" | "s" | "w";
type DragSession = {
  kind: FloorObjectKind;
  id: string;
  mode: "move" | "resize" | "rotate";
  handle?: ResizeHandle;
  startX: number;
  startY: number;
  baseX: number;
  baseY: number;
  baseW: number;
  baseH: number;
  baseRot: number;
  minW: number;
  minH: number;
  maxW: number;
  maxH: number;
  lockAspect: boolean;
  seq: number;
};

const HANDLE_POS: Record<ResizeHandle, string> = {
  nw: "-left-2 -top-2 cursor-nwse-resize",
  ne: "-right-2 -top-2 cursor-nesw-resize",
  sw: "-left-2 -bottom-2 cursor-nesw-resize",
  se: "-right-2 -bottom-2 cursor-nwse-resize",
  n: "-top-2 left-1/2 -translate-x-1/2 cursor-ns-resize",
  e: "-right-2 top-1/2 -translate-y-1/2 cursor-ew-resize",
  s: "-bottom-2 left-1/2 -translate-x-1/2 cursor-ns-resize",
  w: "-left-2 top-1/2 -translate-y-1/2 cursor-ew-resize",
};

function ObjectHandles({
  handles,
  showRotate,
  onResizeStart,
  onRotateStart,
}: {
  handles: ResizeHandle[];
  showRotate: boolean;
  onResizeStart: (event: ReactPointerEvent, handle: ResizeHandle) => void;
  onRotateStart: (event: ReactPointerEvent) => void;
}) {
  return (
    <>
      {handles.map((handle) => (
        <span
          key={handle}
          aria-hidden
          onPointerDown={(event) => onResizeStart(event, handle)}
          className={cn(
            "absolute z-30 h-4 w-4 touch-none rounded-full border-2 border-[var(--pos-panel)] bg-[var(--pos-accent)] shadow-[0_0_0_2px_var(--pos-accent-bg),0_2px_6px_rgba(0,0,0,0.4)]",
            HANDLE_POS[handle],
          )}
        />
      ))}
      {showRotate ? (
        <span aria-hidden className="absolute -top-11 left-1/2 z-30 flex -translate-x-1/2 flex-col items-center">
          <span
            onPointerDown={onRotateStart}
            className="h-5 w-5 cursor-grab touch-none rounded-full border-2 border-[var(--pos-accent)] bg-[var(--pos-panel)] shadow-[0_0_0_2px_var(--pos-accent-bg),0_2px_6px_rgba(0,0,0,0.4)] active:cursor-grabbing"
          />
          <span className="h-6 w-px bg-[var(--pos-accent)] opacity-60" />
        </span>
      ) : null}
    </>
  );
}

/** tiny schematic previews for the shape picker */
function ShapeGlyph({ shape }: { shape: BarPosTableShape }) {
  const stroke = { fill: "none", stroke: "currentColor", strokeWidth: 1.6 } as const;
  return (
    <svg viewBox="0 0 34 24" aria-hidden className="h-6 w-9">
      {shape === "round" ? <circle cx="17" cy="12" r="8" {...stroke} /> : null}
      {shape === "square" ? <rect x="9" y="4" width="16" height="16" rx="2" {...stroke} /> : null}
      {shape === "rectangle" ? <rect x="6" y="6" width="22" height="13" rx="2" {...stroke} /> : null}
      {shape === "banquet" ? <rect x="3" y="8" width="28" height="8" rx="1.5" {...stroke} /> : null}
      {shape === "oval" ? <ellipse cx="17" cy="12" rx="11" ry="7" {...stroke} /> : null}
      {shape === "highTop" ? (
        <>
          <circle cx="17" cy="12" r="6.5" {...stroke} />
          <circle cx="17" cy="12" r="2" {...stroke} />
        </>
      ) : null}
      {shape === "sofa" ? (
        <>
          <rect x="5" y="7" width="24" height="12" rx="5" {...stroke} />
          <path d="M8 11h18" {...stroke} />
        </>
      ) : null}
      {shape === "booth" ? (
        <>
          <path d="M6 20V8a3 3 0 0 1 3-3h16a3 3 0 0 1 3 3v12" {...stroke} />
          <path d="M6 9h22" {...stroke} />
        </>
      ) : null}
    </svg>
  );
}

// ---- Inspector form helpers -------------------------------------------------

const INPUT_CLS = "mt-1 h-10 w-full rounded-xl border px-3 text-sm outline-none transition focus:border-[var(--pos-border-active)]";

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block min-w-0 text-[11px] font-medium text-[var(--pos-text-dim)]">
      {label}
      {children}
    </label>
  );
}

function NumField({
  label,
  value,
  onChange,
  min,
  max,
  step = 1,
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
  min: number;
  max: number;
  step?: number;
}) {
  return (
    <Field label={label}>
      <input
        type="number"
        value={value}
        min={min}
        max={max}
        step={step}
        onChange={(event) => onChange(clamp(Number(event.target.value), min, max))}
        className={INPUT_CLS}
      />
    </Field>
  );
}

// ---- Element visuals --------------------------------------------------------

function elementStyleProps(element: BarPosFloorElement): { className: string; style: CSSProperties } {
  const style = element.style ?? "solid";
  const rgb = TONE_RGB[element.tone ?? "gold"];
  if (element.kind === "zone") {
    const alpha = clamp(element.opacity ?? 14, 4, 60) / 100;
    return {
      className: "rounded-2xl",
      style: { backgroundColor: `rgba(${rgb},${alpha})`, border: `1.5px solid rgba(${rgb},0.45)` },
    };
  }
  if (element.kind === "label") {
    return { className: "rounded-xl", style: {} };
  }
  if (element.kind === "wall") {
    if (style === "glass") {
      return {
        className: "rounded",
        style: { backgroundColor: "rgba(148,190,228,0.22)", border: "1.5px solid rgba(148,190,228,0.55)" },
      };
    }
    if (style === "dashed") {
      return { className: "rounded", style: { border: "2px dashed var(--pos-border-strong)" } };
    }
    if (style === "soft") {
      return {
        className: "rounded-full",
        style: { backgroundColor: "var(--pos-accent-bg)", border: "1.5px solid var(--pos-accent-border)" },
      };
    }
    return {
      className: "rounded",
      style: {
        backgroundColor: "var(--pos-wall-fill)",
        border: "1px solid var(--pos-border-strong)",
        boxShadow: "inset 0 1px 0 rgba(255,255,255,0.14), 0 2px 8px rgba(0,0,0,0.25)",
      },
    };
  }
  // divider
  if (style === "dashed") {
    return {
      className: "rounded-full",
      style: {
        backgroundImage: "repeating-linear-gradient(90deg, var(--pos-text-faint) 0 12px, transparent 12px 22px)",
        opacity: 0.85,
      },
    };
  }
  if (style === "rail") {
    return {
      className: "",
      style: {
        borderTop: "2px solid var(--pos-border-strong)",
        borderBottom: "2px solid var(--pos-border-strong)",
        backgroundImage: "repeating-linear-gradient(90deg, var(--pos-border-strong) 0 3px, transparent 3px 16px)",
      },
    };
  }
  if (style === "plant") {
    return {
      className: "rounded-full",
      style: {
        backgroundColor: "rgba(57,182,122,0.12)",
        backgroundImage: "radial-gradient(circle at 9px 50%, rgba(57,182,122,0.75) 0 4px, rgba(57,182,122,0.2) 5px, transparent 7px)",
        backgroundSize: "18px 100%",
      },
    };
  }
  return { className: "rounded-full", style: { backgroundColor: "var(--pos-text-faint)", opacity: 0.8 } };
}

// ---- Screen -----------------------------------------------------------------

export function TablesScreen({ ctrl }: { ctrl: BarPosController }) {
  const { s, money } = ctrl;
  const [area, setAreaState] = useState<BarPosTableArea>("salon");
  const [editMode, setEditMode] = useState(false);
  const [selectedElementId, setSelectedElementId] = useState<string | null>(null);
  const [snapToGrid, setSnapToGrid] = useState(true);
  const [gridVisible, setGridVisible] = useState(true);
  const [showChairs, setShowChairs] = useState(true);
  const [dragInfo, setDragInfo] = useState<{ id: string; mode: DragSession["mode"] } | null>(null);
  const [zoom, setZoom] = useState(0.75);
  const [history, setHistory] = useState<BarPosFloorLayout[]>([]);
  const [future, setFuture] = useState<BarPosFloorLayout[]>([]);
  const [, forceTick] = useState(0);

  const [draftLayout, setDraftLayoutState] = useState<BarPosFloorLayout>(ctrl.data.tableLayout);
  const draftRef = useRef(draftLayout);
  const setDraft = useCallback((next: BarPosFloorLayout) => {
    draftRef.current = next;
    setDraftLayoutState(next);
  }, []);

  const editModeRef = useRef(editMode);
  editModeRef.current = editMode;
  const savedJsonRef = useRef(JSON.stringify(ctrl.data.tableLayout));
  const lastKeyRef = useRef("");
  const dragRef = useRef<DragSession | null>(null);
  const dragSeqRef = useRef(0);
  const worldRef = useRef<HTMLDivElement | null>(null);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const fitModeRef = useRef(true);

  // Re-render every 30s so the "open for" duration in the detail panel ticks.
  useEffect(() => {
    const id = window.setInterval(() => forceTick((value) => value + 1), 30_000);
    return () => window.clearInterval(id);
  }, []);

  // Server refreshes must not wipe an active edit draft.
  useEffect(() => {
    if (!editModeRef.current) {
      draftRef.current = ctrl.data.tableLayout;
      setDraftLayoutState(ctrl.data.tableLayout);
      savedJsonRef.current = JSON.stringify(ctrl.data.tableLayout);
    }
  }, [ctrl.data.tableLayout]);

  const dirty = editMode && JSON.stringify(draftLayout) !== savedJsonRef.current;

  // Warn about unsaved draft changes on tab close / navigation.
  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty]);

  // ---- Zoom / fit -----------------------------------------------------------

  const applyFit = useCallback(() => {
    const el = viewportRef.current;
    if (!el) return;
    const z = Math.min((el.clientWidth - FIT_MARGIN) / WORLD_W, (el.clientHeight - FIT_MARGIN) / WORLD_H);
    setZoom(clamp(Math.round(z * 100) / 100, 0.3, 1.5));
  }, []);

  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    applyFit();
    const observer = new ResizeObserver(() => {
      if (fitModeRef.current) applyFit();
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [applyFit]);

  function fitView() {
    fitModeRef.current = true;
    applyFit();
  }

  function zoomBy(delta: number) {
    fitModeRef.current = false;
    setZoom((value) => clamp(Math.round((value + delta) * 100) / 100, 0.3, 2));
  }

  function zoomReset() {
    fitModeRef.current = false;
    setZoom(1);
  }

  // ---- Draft mutations with undo history ------------------------------------
  // Consecutive mutations sharing the same action key are coalesced into one
  // undo step (a whole drag, or typing inside one inspector field).

  function mutateDraft(key: string, updater: (layout: BarPosFloorLayout) => BarPosFloorLayout) {
    const current = draftRef.current;
    const next = updater(current);
    if (next === current) return;
    if (lastKeyRef.current !== key) {
      setHistory((h) => [...h.slice(-59), current]);
      setFuture([]);
      lastKeyRef.current = key;
    }
    setDraft(next);
  }

  function undo() {
    if (history.length === 0) return;
    const previous = history[history.length - 1];
    setHistory(history.slice(0, -1));
    setFuture([...future, draftRef.current]);
    setDraft(previous);
    lastKeyRef.current = "";
  }

  function redo() {
    if (future.length === 0) return;
    const next = future[future.length - 1];
    setFuture(future.slice(0, -1));
    setHistory([...history, draftRef.current]);
    setDraft(next);
    lastKeyRef.current = "";
  }

  function updateDraftTable(id: string, patch: Partial<BarPosTable>, key?: string) {
    mutateDraft(key ?? `table-${id}-${Object.keys(patch).join(",")}`, (layout) => ({
      ...layout,
      tables: layout.tables.map((table) => (table.id === id ? { ...table, ...patch } : table)),
    }));
  }

  function updateDraftElement(id: string, patch: Partial<BarPosFloorElement>, key?: string) {
    mutateDraft(key ?? `element-${id}-${Object.keys(patch).join(",")}`, (layout) => ({
      ...layout,
      elements: layout.elements.map((element) => (element.id === id ? { ...element, ...patch } : element)),
    }));
  }

  // ---- Mode switching ---------------------------------------------------------

  function setArea(next: BarPosTableArea) {
    setAreaState(next);
    if (editMode) {
      setSelectedElementId(null);
      ctrl.setSelectedTableId(null);
    }
  }

  function enterEditMode() {
    const snapshot = JSON.parse(JSON.stringify(ctrl.data.tableLayout)) as BarPosFloorLayout;
    setDraft(snapshot);
    savedJsonRef.current = JSON.stringify(ctrl.data.tableLayout);
    setHistory([]);
    setFuture([]);
    lastKeyRef.current = "";
    setSelectedElementId(null);
    setEditMode(true);
  }

  function exitEditMode(options?: { skipConfirm?: boolean }) {
    if (!options?.skipConfirm && dirty && !window.confirm(s.tables.unsavedWarning)) return;
    setEditMode(false);
    setSelectedElementId(null);
    setHistory([]);
    setFuture([]);
    dragRef.current = null;
    setDragInfo(null);
    setDraft(ctrl.data.tableLayout);
    fitView();
  }

  async function saveLayout() {
    const ok = await ctrl.saveTableLayout(draftRef.current);
    if (ok) {
      savedJsonRef.current = JSON.stringify(draftRef.current);
      exitEditMode({ skipConfirm: true });
    }
  }

  // ---- Data views -------------------------------------------------------------

  const layoutTables = editMode ? draftLayout.tables : ctrl.data.tables;
  const layoutElements = editMode ? draftLayout.elements : ctrl.data.tableLayout.elements;

  const statusOf = (table: BarPosTable): TableStatus => {
    const check = ctrl.checkForTable(table.name);
    if (!check) return "free";
    return ctrl.billRequested.has(table.name) ? "bill" : "occupied";
  };

  const query = editMode ? "" : ctrl.searchQuery.trim().toLocaleLowerCase("tr");
  const areaTables = useMemo(() => {
    const source = query
      ? layoutTables.filter((table) => table.name.toLocaleLowerCase("tr").includes(query))
      : layoutTables.filter((table) => table.area === area);
    return [...source].sort((a, b) => (a.zIndex ?? 30) - (b.zIndex ?? 30));
  }, [layoutTables, area, query]);

  const areaElements = useMemo(() => {
    if (query) return [];
    return [...layoutElements]
      .filter((element) => (element.area ?? "salon") === area)
      .sort((a, b) => (a.zIndex ?? 10) - (b.zIndex ?? 10));
  }, [layoutElements, area, query]);

  const selected = layoutTables.find((table) => table.id === ctrl.selectedTableId) ?? null;
  const selectedElement = editMode ? draftLayout.elements.find((element) => element.id === selectedElementId) ?? null : null;
  const selectedCheck = selected ? ctrl.checkForTable(selected.name) : undefined;
  const selectedStatus: TableStatus | null = selected ? statusOf(selected) : null;
  const selectedTotals = selectedCheck ? checkTotalsOf(selectedCheck) : null;

  const quickProducts = ctrl.data.products.filter((product) => product.popular).slice(0, 4);
  const quickList = quickProducts.length > 0 ? quickProducts : ctrl.data.products.slice(0, 4);

  function openFor(openedAt: string): string {
    const minutes = Math.max(0, Math.floor((Date.now() - new Date(openedAt).getTime()) / 60000));
    const hours = Math.floor(minutes / 60);
    return `${String(hours).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
  }

  // ---- Selection ---------------------------------------------------------------

  function selectTable(id: string | null) {
    ctrl.setSelectedTableId(id);
    if (id) setSelectedElementId(null);
  }

  function selectElement(id: string | null) {
    setSelectedElementId(id);
    if (id) ctrl.setSelectedTableId(null);
  }

  function deselectAll() {
    ctrl.setSelectedTableId(null);
    setSelectedElementId(null);
  }

  // ---- Pointer interactions ------------------------------------------------------

  function canvasPoint(event: Pick<PointerEvent, "clientX" | "clientY">) {
    const rect = worldRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0) return { x: 0, y: 0 };
    return { x: ((event.clientX - rect.left) / rect.width) * 100, y: ((event.clientY - rect.top) / rect.height) * 100 };
  }

  function beginDrag(event: ReactPointerEvent, kind: FloorObjectKind, id: string, mode: DragSession["mode"], handle?: ResizeHandle) {
    if (!editMode) return;
    const table = kind === "table" ? draftRef.current.tables.find((item) => item.id === id) : null;
    const element = kind === "element" ? draftRef.current.elements.find((item) => item.id === id) : null;
    const object = table ?? element;
    if (!object) return;
    event.stopPropagation();
    if (kind === "table") selectTable(id);
    else selectElement(id);
    if (object.locked) return;
    event.preventDefault();
    const point = canvasPoint(event.nativeEvent);
    const shape = table ? table.shape ?? "round" : null;
    const limits = table
      ? { ...tableMinPx(shape ?? "round"), maxW: TABLE_MAX_W_PX, maxH: TABLE_MAX_H_PX }
      : (() => {
          const rules = elementSizeRules(element!.kind);
          return { w: rules.minW, h: rules.minH, maxW: rules.maxW, maxH: rules.maxH };
        })();
    dragSeqRef.current += 1;
    dragRef.current = {
      kind,
      id,
      mode,
      handle,
      startX: point.x,
      startY: point.y,
      baseX: object.x ?? 10,
      baseY: object.y ?? 10,
      baseW: object.w ?? 16,
      baseH: object.h ?? 16,
      baseRot: object.rotation ?? 0,
      minW: limits.w,
      minH: limits.h,
      maxW: limits.maxW,
      maxH: limits.maxH,
      lockAspect: shape ? LOCKED_SHAPES.has(shape) : false,
      seq: dragSeqRef.current,
    };
    setDragInfo({ id, mode });
    event.currentTarget.setPointerCapture?.(event.pointerId);
  }

  function applyDrag(event: ReactPointerEvent) {
    const drag = dragRef.current;
    if (!drag) return;
    event.preventDefault();
    const point = canvasPoint(event.nativeEvent);
    const doSnap = event.shiftKey ? !snapToGrid : snapToGrid;
    const key = `drag-${drag.seq}`;
    const apply = (patch: Partial<BarPosTable> & Partial<BarPosFloorElement>) => {
      if (drag.kind === "table") updateDraftTable(drag.id, patch, key);
      else updateDraftElement(drag.id, patch, key);
    };

    if (drag.mode === "rotate") {
      const cx = pxW(drag.baseX + drag.baseW / 2);
      const cy = pxH(drag.baseY + drag.baseH / 2);
      const angle = (Math.atan2(pxH(point.y) - cy, pxW(point.x) - cx) * 180) / Math.PI + 90;
      const snapped = doSnap ? Math.round(angle / 15) * 15 : Math.round(angle);
      apply({ rotation: normalizeAngle(snapped) });
      return;
    }

    if (drag.mode === "move") {
      const nx = pctW(snapValue(pxW(drag.baseX + (point.x - drag.startX)), doSnap));
      const ny = pctH(snapValue(pxH(drag.baseY + (point.y - drag.startY)), doSnap));
      apply({ x: clamp(nx, 0, 100 - drag.baseW), y: clamp(ny, 0, 100 - drag.baseH) });
      return;
    }

    // Resize: rotate the pointer delta into the object's local frame, apply it
    // per handle, then shift the center so the opposite side stays anchored —
    // exact for any rotation and identical to the classic logic at 0°.
    const theta = (drag.baseRot * Math.PI) / 180;
    const cos = Math.cos(theta);
    const sin = Math.sin(theta);
    const dxPx = pxW(point.x - drag.startX);
    const dyPx = pxH(point.y - drag.startY);
    const localDx = dxPx * cos + dyPx * sin;
    const localDy = -dxPx * sin + dyPx * cos;
    const baseWPx = pxW(drag.baseW);
    const baseHPx = pxH(drag.baseH);
    let w2 = baseWPx;
    let h2 = baseHPx;
    let sx = 0;
    let sy = 0;
    if (drag.handle?.includes("e")) { w2 = baseWPx + localDx; sx = 1; }
    if (drag.handle?.includes("w")) { w2 = baseWPx - localDx; sx = -1; }
    if (drag.handle?.includes("s")) { h2 = baseHPx + localDy; sy = 1; }
    if (drag.handle?.includes("n")) { h2 = baseHPx - localDy; sy = -1; }
    w2 = clamp(snapValue(w2, doSnap), drag.minW, drag.maxW);
    h2 = clamp(snapValue(h2, doSnap), drag.minH, drag.maxH);
    if (drag.lockAspect) {
      const target = sx !== 0 && sy !== 0 ? Math.max(w2, h2) : sx !== 0 ? w2 : h2;
      const bounded = clamp(target, Math.max(drag.minW, drag.minH), Math.min(drag.maxW, drag.maxH));
      w2 = bounded;
      h2 = bounded;
    }
    const dw = w2 - baseWPx;
    const dh = h2 - baseHPx;
    const shiftX = (sx * dw) / 2;
    const shiftY = (sy * dh) / 2;
    const centerX = pxW(drag.baseX) + baseWPx / 2 + shiftX * cos - shiftY * sin;
    const centerY = pxH(drag.baseY) + baseHPx / 2 + shiftX * sin + shiftY * cos;
    const nw = pctW(w2);
    const nh = pctH(h2);
    apply({
      x: clamp(pctW(centerX - w2 / 2), 0, 100 - nw),
      y: clamp(pctH(centerY - h2 / 2), 0, 100 - nh),
      w: nw,
      h: nh,
    });
  }

  function endDrag() {
    dragRef.current = null;
    setDragInfo(null);
  }

  // ---- Object creation / actions ---------------------------------------------

  function addDraftTable(shape: BarPosTableShape = "round") {
    const preset = SHAPE_PRESETS[shape];
    const count = draftRef.current.tables.length;
    let n = count + 1;
    const names = new Set(draftRef.current.tables.map((table) => table.name));
    while (names.has(`T${n}`)) n += 1;
    const table: BarPosTable = {
      id: uid("custom"),
      demo: true,
      name: `T${n}`,
      capacity: 4,
      area,
      shape,
      x: clamp(34 + (count % 4) * 6, 0, 100 - pctW(preset.w)),
      y: clamp(30 + (Math.floor(count / 4) % 3) * 10, 0, 100 - pctH(preset.h)),
      w: pctW(preset.w),
      h: pctH(preset.h),
      zone: null,
      rotation: 0,
      zIndex: 30 + count,
      locked: false,
    };
    mutateDraft(`add-${table.id}`, (layout) => ({ ...layout, tables: [...layout.tables, table] }));
    selectTable(table.id);
  }

  function addElement(kind: BarPosFloorElementKind) {
    const sizes: Record<BarPosFloorElementKind, { w: number; h: number }> = {
      wall: { w: 360, h: 14 },
      divider: { w: 280, h: 8 },
      zone: { w: 320, h: 220 },
      label: { w: 150, h: 36 },
    };
    const size = sizes[kind];
    const element: BarPosFloorElement = {
      id: uid(kind),
      kind,
      label: kind === "zone" ? s.areas[area] : kind === "label" ? s.tables.kinds.label : "",
      area,
      x: kind === "wall" ? 6 : 10,
      y: kind === "wall" ? 4 : 12,
      w: pctW(size.w),
      h: pctH(size.h),
      rotation: 0,
      zIndex: kind === "zone" ? 2 : kind === "label" ? 40 : 12,
      locked: false,
      style: kind === "divider" ? "dashed" : "solid",
      opacity: kind === "zone" ? 14 : 22,
      fontSize: 18,
      tone: "gold",
    };
    mutateDraft(`add-${element.id}`, (layout) => ({ ...layout, elements: [...layout.elements, element] }));
    selectElement(element.id);
  }

  function duplicateSelected() {
    if (selectedElement) {
      const copy: BarPosFloorElement = {
        ...selectedElement,
        id: uid(selectedElement.kind),
        x: clamp(selectedElement.x + pctW(24), 0, 100 - selectedElement.w),
        y: clamp(selectedElement.y + pctH(24), 0, 100 - selectedElement.h),
        zIndex: (selectedElement.zIndex ?? 10) + 1,
        locked: false,
      };
      mutateDraft(`add-${copy.id}`, (layout) => ({ ...layout, elements: [...layout.elements, copy] }));
      selectElement(copy.id);
      return;
    }
    if (!selected) return;
    const copy: BarPosTable = {
      ...selected,
      id: uid("custom"),
      demo: true,
      name: `${selected.name} 2`,
      x: clamp((selected.x ?? 10) + pctW(24), 0, 100 - (selected.w ?? 16)),
      y: clamp((selected.y ?? 10) + pctH(24), 0, 100 - (selected.h ?? 16)),
      zIndex: (selected.zIndex ?? 30) + 1,
      locked: false,
    };
    mutateDraft(`add-${copy.id}`, (layout) => ({ ...layout, tables: [...layout.tables, copy] }));
    selectTable(copy.id);
  }

  function deleteSelected() {
    if (selectedElement) {
      if (!window.confirm(s.tables.deleteConfirm)) return;
      const id = selectedElement.id;
      mutateDraft(`delete-${id}`, (layout) => ({ ...layout, elements: layout.elements.filter((element) => element.id !== id) }));
      setSelectedElementId(null);
      return;
    }
    if (!selected || !editMode) return;
    if (!window.confirm(s.tables.deleteConfirm)) return;
    const id = selected.id;
    mutateDraft(`delete-${id}`, (layout) => ({ ...layout, tables: layout.tables.filter((table) => table.id !== id) }));
    ctrl.setSelectedTableId(null);
  }

  function nudgeSelected(dxPx: number, dyPx: number) {
    if (selected && !selected.locked) {
      const w = selected.w ?? 16;
      const h = selected.h ?? 16;
      updateDraftTable(selected.id, {
        x: clamp((selected.x ?? 10) + pctW(dxPx), 0, 100 - w),
        y: clamp((selected.y ?? 10) + pctH(dyPx), 0, 100 - h),
      }, `nudge-${selected.id}`);
    }
    if (selectedElement && !selectedElement.locked) {
      updateDraftElement(selectedElement.id, {
        x: clamp(selectedElement.x + pctW(dxPx), 0, 100 - selectedElement.w),
        y: clamp(selectedElement.y + pctH(dyPx), 0, 100 - selectedElement.h),
      }, `nudge-${selectedElement.id}`);
    }
  }

  function rotateSelected(delta: number) {
    if (selected && !selected.locked) {
      updateDraftTable(selected.id, { rotation: normalizeAngle((selected.rotation ?? 0) + delta) }, `rot-${selected.id}`);
    }
    if (selectedElement && !selectedElement.locked && selectedElement.kind !== "zone") {
      updateDraftElement(selectedElement.id, { rotation: normalizeAngle((selectedElement.rotation ?? 0) + delta) }, `rot-${selectedElement.id}`);
    }
  }

  function shiftLayer(delta: number) {
    if (selected) {
      updateDraftTable(selected.id, { zIndex: clamp((selected.zIndex ?? 30) + delta, 0, 999) }, `layer-${selected.id}`);
    }
    if (selectedElement) {
      updateDraftElement(selectedElement.id, { zIndex: clamp((selectedElement.zIndex ?? 10) + delta, 0, 999) }, `layer-${selectedElement.id}`);
    }
  }

  // ---- Keyboard shortcuts -----------------------------------------------------

  const keyHandlerRef = useRef<(event: KeyboardEvent) => void>(() => {});
  keyHandlerRef.current = (event: KeyboardEvent) => {
    const target = event.target as HTMLElement | null;
    if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || target.isContentEditable)) return;
    const meta = event.metaKey || event.ctrlKey;
    const lower = event.key.toLocaleLowerCase("en-US");
    if (meta && lower === "z") {
      event.preventDefault();
      if (event.shiftKey) redo();
      else undo();
      return;
    }
    if (meta && lower === "y") {
      event.preventDefault();
      redo();
      return;
    }
    if (meta && lower === "d") {
      event.preventDefault();
      duplicateSelected();
      return;
    }
    if (event.key === "Delete" || event.key === "Backspace") {
      event.preventDefault();
      deleteSelected();
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      if (selected || selectedElement) deselectAll();
      else exitEditMode();
      return;
    }
    if (lower === "r" && !meta) {
      event.preventDefault();
      rotateSelected(event.shiftKey ? -15 : 15);
      return;
    }
    const base = snapToGrid ? SNAP_PX : 4;
    const step = event.shiftKey ? base * 4 : base;
    if (event.key === "ArrowUp") { event.preventDefault(); nudgeSelected(0, -step); }
    if (event.key === "ArrowDown") { event.preventDefault(); nudgeSelected(0, step); }
    if (event.key === "ArrowLeft") { event.preventDefault(); nudgeSelected(-step, 0); }
    if (event.key === "ArrowRight") { event.preventDefault(); nudgeSelected(step, 0); }
  };

  useEffect(() => {
    if (!editMode) return;
    const handler = (event: KeyboardEvent) => keyHandlerRef.current(event);
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [editMode]);

  // ---- Derived edit info -------------------------------------------------------

  const canEditLayout = ctrl.data.staff.canManagePosTheme;
  const hasSelection = Boolean(editMode && (selected || selectedElement));
  const zoneNamesInArea = useMemo(
    () => [...new Set(areaElements.filter((element) => element.kind === "zone" && element.label).map((element) => element.label))],
    [areaElements],
  );

  const areaCapacity = areaTables.reduce((sum, table) => sum + table.capacity, 0);

  function resetSelectedSize() {
    if (selected) {
      const preset = SHAPE_PRESETS[selected.shape ?? "round"];
      updateDraftTable(selected.id, { w: pctW(preset.w), h: pctH(preset.h) }, `resetsize-${selected.id}`);
    }
  }

  function applyShape(shape: BarPosTableShape) {
    if (!selected) return;
    const preset = SHAPE_PRESETS[shape];
    updateDraftTable(selected.id, { shape, w: pctW(preset.w), h: pctH(preset.h) }, `shape-${selected.id}`);
  }

  // ---- Render ----------------------------------------------------------------

  return (
    <div className="grid h-full min-h-0 gap-3 xl:grid-cols-[minmax(0,1fr)_minmax(300px,340px)]">
      <div className="flex min-h-0 min-w-0 flex-col gap-2.5">
        {/* Header row: area tabs + (service: legend & actions | edit: mode badge) */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex gap-1.5">
            {AREAS.map((key) => (
              <PosChip key={key} active={!query && key === area} onClick={() => setArea(key)}>
                {s.areas[key]}
              </PosChip>
            ))}
          </div>
          {editMode ? (
            <div className="ml-auto flex flex-wrap items-center gap-2">
              {dirty ? <PosBadge tone="amber">{s.tables.unsavedBadge}</PosBadge> : null}
              <PosBadge tone="gold"><PosIcon name="pencil" className="h-3.5 w-3.5" /> {s.tables.editBadge}</PosBadge>
            </div>
          ) : (
            <div className="ml-auto flex flex-wrap items-center gap-3 text-[11px] text-[var(--pos-text-dim)]">
              <span className="flex items-center gap-1.5">
                <PosDot tone="green" /> {s.tables.statuses.free}
              </span>
              <span className="flex items-center gap-1.5">
                <PosDot tone="red" /> {s.tables.statuses.occupied}
              </span>
              <span className="flex items-center gap-1.5">
                <PosDot tone="purple" /> {s.tables.statuses.reserved}
              </span>
              <span className="flex items-center gap-1.5">
                <PosDot tone="amber" /> {s.tables.statuses.bill}
              </span>
              {ctrl.data.tablesAreDemo ? <PosBadge tone="dim">{s.demoBadge}</PosBadge> : null}
              <PosButton className="min-h-9 px-3 text-xs" onClick={() => { ctrl.setCartTableName(s.order.walkIn); ctrl.goto("order"); }}>
                <PosIcon name="bolt" /> {s.tables.quickSale}
              </PosButton>
              {canEditLayout ? (
                <PosButton className="min-h-9 px-3 text-xs" onClick={enterEditMode}>
                  <PosIcon name="sliders" /> {s.tables.editLayout}
                </PosButton>
              ) : null}
            </div>
          )}
        </div>

        {/* Edit toolbar */}
        {editMode ? (
          <div className="flex flex-wrap items-center gap-1.5 rounded-2xl border border-[var(--pos-accent-border)] bg-[var(--pos-panel-glass)] p-1.5 shadow-[inset_0_1px_0_var(--pos-accent-bg)]">
            <PosButton className="min-h-9 px-2.5 text-xs" title={s.tables.addTable} onClick={() => addDraftTable()}>
              <PosIcon name="plus" /> {s.tables.addTable}
            </PosButton>
            <PosButton className="min-h-9 px-2.5 text-xs" title={s.tables.addWall} onClick={() => addElement("wall")}>
              <PosIcon name="wall" /> {s.tables.kinds.wall}
            </PosButton>
            <PosButton className="min-h-9 px-2.5 text-xs" title={s.tables.addDivider} onClick={() => addElement("divider")}>
              <PosIcon name="minus" /> {s.tables.kinds.divider}
            </PosButton>
            <PosButton className="min-h-9 px-2.5 text-xs" title={s.tables.addZone} onClick={() => addElement("zone")}>
              <PosIcon name="map" /> {s.tables.kinds.zone}
            </PosButton>
            <PosButton className="min-h-9 px-2.5 text-xs" title={s.tables.addLabel} onClick={() => addElement("label")}>
              <PosIcon name="tag" /> {s.tables.kinds.label}
            </PosButton>
            <span aria-hidden className="mx-0.5 h-6 w-px bg-[var(--pos-border)]" />
            <PosButton className="min-h-9 px-2.5 text-xs" title={s.tables.undo} disabled={history.length === 0} onClick={undo}>
              <PosIcon name="undo" />
            </PosButton>
            <PosButton className="min-h-9 px-2.5 text-xs" title={s.tables.redo} disabled={future.length === 0} onClick={redo}>
              <PosIcon name="redo" />
            </PosButton>
            <span aria-hidden className="mx-0.5 h-6 w-px bg-[var(--pos-border)]" />
            <PosButton className="min-h-9 px-2.5 text-xs" title={s.tables.duplicate} disabled={!hasSelection} onClick={duplicateSelected}>
              <PosIcon name="copy" /> {s.tables.duplicate}
            </PosButton>
            <PosButton className="min-h-9 px-2.5 text-xs" title={s.tables.delete} disabled={!hasSelection} onClick={deleteSelected}>
              <PosIcon name="trash" /> {s.tables.delete}
            </PosButton>
            <span aria-hidden className="mx-0.5 h-6 w-px bg-[var(--pos-border)]" />
            <PosChip className="min-h-9 px-2.5 text-xs" active={gridVisible} onClick={() => setGridVisible((value) => !value)}>
              <PosIcon name="grid" /> <span className="ml-1">{gridVisible ? s.tables.gridOn : s.tables.gridOff}</span>
            </PosChip>
            <PosChip className="min-h-9 px-2.5 text-xs" active={snapToGrid} onClick={() => setSnapToGrid((value) => !value)}>
              <PosIcon name="magnet" /> <span className="ml-1">{snapToGrid ? s.tables.snapOn : s.tables.snapOff}</span>
            </PosChip>
            <PosChip className="min-h-9 px-2.5 text-xs" active={showChairs} onClick={() => setShowChairs((value) => !value)}>
              <PosIcon name="chair" /> <span className="ml-1">{showChairs ? s.tables.showChairs : s.tables.hideChairs}</span>
            </PosChip>
            <span aria-hidden className="mx-0.5 h-6 w-px bg-[var(--pos-border)]" />
            <PosButton className="min-h-9 px-2 text-xs" title={s.tables.zoomOut} onClick={() => zoomBy(-0.1)}>
              <PosIcon name="zoomOut" />
            </PosButton>
            <PosButton className="min-h-9 px-2 text-xs tabular-nums" title={s.tables.zoomReset} onClick={zoomReset}>
              {Math.round(zoom * 100)}%
            </PosButton>
            <PosButton className="min-h-9 px-2 text-xs" title={s.tables.zoomIn} onClick={() => zoomBy(0.1)}>
              <PosIcon name="zoomIn" />
            </PosButton>
            <PosButton className="min-h-9 px-2.5 text-xs" title={s.tables.fitView} onClick={fitView}>
              <PosIcon name="frame" /> {s.tables.fitView}
            </PosButton>
            <span className="ml-auto flex items-center gap-1.5">
              <PosButton variant="gold" className="min-h-9 px-3 text-xs" disabled={ctrl.busy} onClick={() => void saveLayout()}>
                <PosIcon name="check" /> {s.tables.saveLayout}
              </PosButton>
              <PosButton className="min-h-9 px-3 text-xs" onClick={() => exitEditMode()}>
                <PosIcon name="close" /> {s.tables.discardLayout}
              </PosButton>
            </span>
          </div>
        ) : null}

        {/* Floor canvas: internally scrolling, zoomable world */}
        <PosCard className="relative min-h-[320px] min-w-0 flex-1 overflow-hidden p-1.5">
          <div
            ref={viewportRef}
            className="pms-touch-scroll relative h-full w-full overflow-auto rounded-xl"
            onPointerMove={editMode ? applyDrag : undefined}
            onPointerUp={editMode ? endDrag : undefined}
            onPointerCancel={editMode ? endDrag : undefined}
          >
            <div
              className="grid min-h-full min-w-full place-items-center p-7"
              onPointerDown={(event) => {
                if (editMode && event.target === event.currentTarget) deselectAll();
              }}
            >
              <div className="relative shrink-0" style={{ width: WORLD_W * zoom, height: WORLD_H * zoom }}>
                <div
                  ref={worldRef}
                  role={editMode ? "application" : undefined}
                  aria-label={editMode ? s.tables.editBadge : undefined}
                  onPointerDown={(event) => {
                    if (editMode && event.target === event.currentTarget) deselectAll();
                  }}
                  className={cn(
                    "absolute left-0 top-0 select-none rounded-xl border border-[var(--pos-border)]",
                    editMode ? "border-dashed border-[var(--pos-border-strong)]" : "",
                  )}
                  style={{
                    width: WORLD_W,
                    height: WORLD_H,
                    transform: `scale(${zoom})`,
                    transformOrigin: "0 0",
                    backgroundColor: "var(--pos-canvas-bg)",
                    backgroundImage:
                      editMode && gridVisible
                        ? "linear-gradient(var(--pos-canvas-grid) 1px, transparent 1px), linear-gradient(90deg, var(--pos-canvas-grid) 1px, transparent 1px)"
                        : undefined,
                    backgroundSize: editMode && gridVisible ? `${SNAP_PX}px ${SNAP_PX}px` : undefined,
                  }}
                >
                  <p aria-hidden className="bar-pos-serif pointer-events-none absolute right-5 top-3 text-2xl uppercase tracking-[0.35em] text-[var(--pos-accent)] opacity-25">
                    {query ? "" : s.areas[area]}
                  </p>
                  {editMode && areaTables.length === 0 && areaElements.length === 0 ? (
                    <p className="pointer-events-none absolute inset-x-10 top-1/2 -translate-y-1/2 text-center text-base text-[var(--pos-text-dim)]">
                      {s.tables.emptyAreaHint}
                    </p>
                  ) : null}

                  {/* Elements (zones under tables via zIndex) */}
                  {areaElements.map((element) => {
                    const isSelected = editMode && selectedElementId === element.id;
                    const isLinear = element.kind === "wall" || element.kind === "divider";
                    const visual = elementStyleProps(element);
                    const rgb = TONE_RGB[element.tone ?? "gold"];
                    const dragging = dragInfo?.id === element.id;
                    return (
                      <div
                        key={element.id}
                        role={editMode ? "button" : undefined}
                        tabIndex={editMode ? 0 : undefined}
                        aria-label={element.label || s.tables.kinds[element.kind]}
                        onPointerDown={(event) => beginDrag(event, "element", element.id, "move")}
                        onKeyDown={(event) => {
                          if (editMode && (event.key === "Enter" || event.key === " ")) {
                            event.preventDefault();
                            selectElement(element.id);
                          }
                        }}
                        className={cn(
                          "absolute touch-none",
                          visual.className,
                          editMode ? (element.locked ? "cursor-default" : "cursor-grab active:cursor-grabbing") : "pointer-events-none",
                          editMode && !element.locked && !isSelected && "hover:shadow-[0_0_0_2px_var(--pos-accent-bg)]",
                          isSelected && "shadow-[0_0_0_2px_var(--pos-border-active),0_0_20px_var(--pos-accent-glow)]",
                          element.locked && editMode && "opacity-75",
                        )}
                        style={{
                          left: `${element.x}%`,
                          top: `${element.y}%`,
                          width: `${element.w}%`,
                          height: `${element.h}%`,
                          zIndex: isSelected ? 500 : element.zIndex ?? 10,
                          transform: `rotate(${element.rotation ?? 0}deg)`,
                          ...visual.style,
                        }}
                      >
                        {element.kind === "zone" ? (
                          <span
                            className="pointer-events-none absolute left-2.5 top-2 max-w-[90%] truncate text-[11px] font-semibold uppercase tracking-[0.18em]"
                            style={{ color: `rgba(${rgb},0.95)` }}
                          >
                            {element.label}
                          </span>
                        ) : element.kind === "label" ? (
                          <span
                            className="bar-pos-serif pointer-events-none flex h-full w-full items-center justify-center overflow-hidden text-center uppercase tracking-[0.2em] text-[var(--pos-accent-text)]"
                            style={{ fontSize: element.fontSize ?? 18 }}
                          >
                            {element.label}
                          </span>
                        ) : (
                          <span className="sr-only">{element.label || s.tables.kinds[element.kind]}</span>
                        )}
                        {element.locked && editMode ? (
                          <span aria-hidden className="absolute -right-2.5 -top-2.5 z-20 flex h-6 w-6 items-center justify-center rounded-full border border-[var(--pos-border-strong)] bg-[var(--pos-panel)] text-[var(--pos-accent)]">
                            <PosIcon name="lock" className="h-3.5 w-3.5" />
                          </span>
                        ) : null}
                        {isSelected && !element.locked ? (
                          <ObjectHandles
                            handles={isLinear ? ["w", "e", "s"] : element.kind === "label" ? [] : ["nw", "ne", "sw", "se", "e", "s"]}
                            showRotate={element.kind !== "zone"}
                            onResizeStart={(event, handle) => beginDrag(event, "element", element.id, "resize", handle)}
                            onRotateStart={(event) => beginDrag(event, "element", element.id, "rotate")}
                          />
                        ) : null}
                        {dragging && dragInfo?.mode === "resize" ? (
                          <span className="pointer-events-none absolute -bottom-7 left-1/2 z-30 -translate-x-1/2 rounded-md border border-[var(--pos-border-strong)] bg-[var(--pos-panel)] px-1.5 py-0.5 text-[10px] tabular-nums text-[var(--pos-accent-text)]">
                            {Math.round(pxW(element.w))} × {Math.round(pxH(element.h))}
                          </span>
                        ) : null}
                        {dragging && dragInfo?.mode === "rotate" ? (
                          <span className="pointer-events-none absolute -bottom-7 left-1/2 z-30 -translate-x-1/2 rounded-md border border-[var(--pos-border-strong)] bg-[var(--pos-panel)] px-1.5 py-0.5 text-[10px] tabular-nums text-[var(--pos-accent-text)]">
                            {element.rotation ?? 0}°
                          </span>
                        ) : null}
                      </div>
                    );
                  })}

                  {/* Tables */}
                  {areaTables.map((table) => {
                    const status = statusOf(table);
                    const style = STATUS_STYLE[status];
                    const check = ctrl.checkForTable(table.name);
                    const isSelected = ctrl.selectedTableId === table.id;
                    const shape = table.shape ?? "round";
                    const wPx = pxW(table.w ?? 16);
                    const hPx = pxH(table.h ?? 16);
                    const seats = clamp(table.capacity, 1, 14);
                    const showMeta = hPx >= 64 && wPx >= 72;
                    const dragging = dragInfo?.id === table.id;
                    return (
                      <div
                        key={table.id}
                        role={editMode ? "button" : undefined}
                        tabIndex={editMode ? 0 : undefined}
                        aria-label={table.name}
                        onPointerDown={editMode ? (event) => beginDrag(event, "table", table.id, "move") : undefined}
                        onKeyDown={(event) => {
                          if (editMode && (event.key === "Enter" || event.key === " ")) {
                            event.preventDefault();
                            selectTable(table.id);
                          }
                        }}
                        className={cn("absolute touch-none", editMode && !table.locked && "cursor-grab active:cursor-grabbing", editMode && table.locked && "cursor-default")}
                        style={{
                          left: `${table.x ?? 10}%`,
                          top: `${table.y ?? 10}%`,
                          width: `${table.w ?? 16}%`,
                          height: `${table.h ?? 16}%`,
                          zIndex: editMode && isSelected ? 500 : table.zIndex ?? 30,
                          transform: `rotate(${table.rotation ?? 0}deg)`,
                        }}
                      >
                        {showChairs && !NO_CHAIR_SHAPES.has(shape)
                          ? Array.from({ length: seats }, (_, index) => {
                              const angle = -90 + (index * 360) / seats;
                              const rad = (angle * Math.PI) / 180;
                              return (
                                <span
                                  key={index}
                                  aria-hidden
                                  className="absolute h-[7px] w-6 rounded-full"
                                  style={{
                                    left: wPx / 2 + Math.cos(rad) * (wPx / 2 + 9),
                                    top: hPx / 2 + Math.sin(rad) * (hPx / 2 + 9),
                                    transform: `translate(-50%,-50%) rotate(${angle + 90}deg)`,
                                    backgroundColor: "var(--pos-chair-fill)",
                                    boxShadow: "inset 0 1px 0 var(--pos-focus-ring)",
                                  }}
                                />
                              );
                            })
                          : null}
                        <button
                          type="button"
                          tabIndex={editMode ? -1 : 0}
                          onClick={
                            editMode
                              ? undefined
                              : (event) => {
                                  event.stopPropagation();
                                  selectTable(table.id);
                                }
                          }
                          className={cn(
                            "absolute inset-0 flex flex-col items-center justify-center gap-0.5 border-2 bg-[image:var(--pos-table-surface)] shadow-[inset_0_1px_0_var(--pos-focus-ring),0_10px_24px_rgba(0,0,0,0.35)] transition-[box-shadow,border-color,transform] duration-150",
                            editMode && "pointer-events-none",
                            !editMode && "hover:scale-[1.04]",
                            tableRadiusClass(shape),
                            style.ring,
                            isSelected &&
                              "border-[var(--pos-border-active)] shadow-[inset_0_1px_0_var(--pos-focus-ring),0_0_0_3px_var(--pos-accent-bg),0_12px_30px_rgba(0,0,0,0.45),0_0_26px_var(--pos-accent-glow)]",
                            table.locked && editMode && "opacity-75",
                          )}
                          aria-pressed={isSelected}
                          aria-label={table.name}
                        >
                          {shape === "highTop" ? <span aria-hidden className="absolute inset-[16%] rounded-full border border-[var(--pos-border-strong)] opacity-60" /> : null}
                          {shape === "sofa" ? <span aria-hidden className="absolute inset-x-[9%] top-[9%] h-[20%] rounded-full" style={{ backgroundColor: "var(--pos-table-inset)" }} /> : null}
                          {shape === "booth" ? <span aria-hidden className="absolute inset-x-[6%] top-[7%] h-[16%] rounded-full" style={{ backgroundColor: "var(--pos-table-inset)" }} /> : null}
                          {shape === "banquet" ? (
                            <>
                              <span aria-hidden className="absolute inset-y-[14%] left-1/3 w-px" style={{ backgroundColor: "var(--pos-table-inset)" }} />
                              <span aria-hidden className="absolute inset-y-[14%] left-2/3 w-px" style={{ backgroundColor: "var(--pos-table-inset)" }} />
                            </>
                          ) : null}
                          <span className="max-w-[86%] truncate text-[13px] font-semibold text-[var(--pos-text)]">{table.name}</span>
                          {showMeta ? <span className={cn("text-[11px] font-medium", style.text)}>{s.tables.statuses[status]}</span> : null}
                          {showMeta ? (
                            check ? (
                              <span className="text-[10px] tabular-nums text-[var(--pos-text-dim)]">{money(checkTotalsOf(check).grossCents)}</span>
                            ) : (
                              <span className="text-[10px] text-[var(--pos-text-faint)]">
                                {table.capacity} {s.tables.person}
                              </span>
                            )
                          ) : null}
                        </button>
                        {table.locked && editMode ? (
                          <span aria-hidden className="absolute -right-2 -top-2 z-20 flex h-6 w-6 items-center justify-center rounded-full border border-[var(--pos-border-strong)] bg-[var(--pos-panel)] text-[var(--pos-accent)]">
                            <PosIcon name="lock" className="h-3.5 w-3.5" />
                          </span>
                        ) : null}
                        {editMode && isSelected && !table.locked ? (
                          <ObjectHandles
                            handles={["nw", "ne", "sw", "se", "e", "s"]}
                            showRotate
                            onResizeStart={(event, handle) => beginDrag(event, "table", table.id, "resize", handle)}
                            onRotateStart={(event) => beginDrag(event, "table", table.id, "rotate")}
                          />
                        ) : null}
                        {dragging && dragInfo?.mode === "resize" ? (
                          <span className="pointer-events-none absolute -bottom-7 left-1/2 z-30 -translate-x-1/2 rounded-md border border-[var(--pos-border-strong)] bg-[var(--pos-panel)] px-1.5 py-0.5 text-[10px] tabular-nums text-[var(--pos-accent-text)]">
                            {Math.round(wPx)} × {Math.round(hPx)}
                          </span>
                        ) : null}
                        {dragging && dragInfo?.mode === "rotate" ? (
                          <span className="pointer-events-none absolute -bottom-7 left-1/2 z-30 -translate-x-1/2 rounded-md border border-[var(--pos-border-strong)] bg-[var(--pos-panel)] px-1.5 py-0.5 text-[10px] tabular-nums text-[var(--pos-accent-text)]">
                            {table.rotation ?? 0}°
                          </span>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        </PosCard>

        {/* Quick product strip (service mode only) */}
        {!editMode ? (
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {quickList.map((product) => (
              <ProductCard key={product.id} ctrl={ctrl} product={product} compact />
            ))}
          </div>
        ) : null}
      </div>

      {/* Right panel: property inspector (edit) or table detail (service) */}
      <PosCard glow className="flex min-h-0 min-w-0 flex-col overflow-auto">
        {editMode ? (
          selectedElement ? (
            <div className="flex min-h-0 flex-1 flex-col">
              <div className="flex items-center justify-between gap-2 border-b border-[var(--pos-border)] px-4 py-3.5">
                <h2 className="bar-pos-serif truncate text-xl text-[var(--pos-text)]">{s.tables.kinds[selectedElement.kind]}</h2>
                <PosBadge tone={selectedElement.locked ? "amber" : "dim"}>
                  {selectedElement.locked ? <PosIcon name="lock" className="h-3 w-3" /> : null} {s.tables.kinds[selectedElement.kind]}
                </PosBadge>
              </div>
              <div className="grid gap-2.5 px-4 py-3">
                {selectedElement.kind !== "divider" ? (
                  <Field label={selectedElement.kind === "label" ? s.tables.elementLabel : selectedElement.kind === "zone" ? s.tables.tableName : s.tables.elementLabel}>
                    <input
                      value={selectedElement.label}
                      onChange={(event) => updateDraftElement(selectedElement.id, { label: event.target.value }, `label-${selectedElement.id}`)}
                      className={INPUT_CLS}
                    />
                  </Field>
                ) : null}
                <div className="grid grid-cols-2 gap-2">
                  <NumField
                    label={selectedElement.kind === "wall" || selectedElement.kind === "divider" ? s.tables.length : s.tables.width}
                    value={Math.round(pxW(selectedElement.w))}
                    min={elementSizeRules(selectedElement.kind).minW}
                    max={elementSizeRules(selectedElement.kind).maxW}
                    onChange={(px) => updateDraftElement(selectedElement.id, { w: clamp(pctW(px), 0, 100 - selectedElement.x) }, `w-${selectedElement.id}`)}
                  />
                  <NumField
                    label={selectedElement.kind === "wall" || selectedElement.kind === "divider" ? s.tables.thickness : s.tables.height}
                    value={Math.round(pxH(selectedElement.h))}
                    min={elementSizeRules(selectedElement.kind).minH}
                    max={elementSizeRules(selectedElement.kind).maxH}
                    onChange={(px) => updateDraftElement(selectedElement.id, { h: clamp(pctH(px), 0, 100 - selectedElement.y) }, `h-${selectedElement.id}`)}
                  />
                  {selectedElement.kind !== "zone" ? (
                    <NumField
                      label={s.tables.rotation}
                      value={selectedElement.rotation ?? 0}
                      min={-180}
                      max={180}
                      step={5}
                      onChange={(deg) => updateDraftElement(selectedElement.id, { rotation: normalizeAngle(deg) }, `rotf-${selectedElement.id}`)}
                    />
                  ) : null}
                  {selectedElement.kind === "wall" || selectedElement.kind === "divider" ? (
                    <Field label={s.tables.objectStyle}>
                      <select
                        value={selectedElement.style ?? "solid"}
                        onChange={(event) => updateDraftElement(selectedElement.id, { style: event.target.value as BarPosFloorElementStyle }, `style-${selectedElement.id}`)}
                        className={INPUT_CLS}
                      >
                        {(selectedElement.kind === "wall" ? (["solid", "soft", "glass", "dashed"] as const) : (["solid", "dashed", "rail", "plant"] as const)).map((style) => (
                          <option key={style} value={style}>
                            {s.tables.styles[style]}
                          </option>
                        ))}
                      </select>
                    </Field>
                  ) : null}
                  {selectedElement.kind === "label" ? (
                    <NumField
                      label={s.tables.fontSize}
                      value={selectedElement.fontSize ?? 18}
                      min={10}
                      max={64}
                      onChange={(px) => updateDraftElement(selectedElement.id, { fontSize: px }, `font-${selectedElement.id}`)}
                    />
                  ) : null}
                </div>
                {selectedElement.kind !== "zone" ? (
                  <div className="grid grid-cols-3 gap-1.5">
                    <PosButton className="min-h-9 px-1 text-xs" onClick={() => rotateSelected(-15)}>
                      <PosIcon name="undo" /> {s.tables.rotateLeft}
                    </PosButton>
                    <PosButton className="min-h-9 px-1 text-xs" onClick={() => rotateSelected(15)}>
                      <PosIcon name="redo" /> {s.tables.rotateRight}
                    </PosButton>
                    <PosButton className="min-h-9 px-1 text-xs" onClick={() => updateDraftElement(selectedElement.id, { rotation: 0 }, `rot0-${selectedElement.id}`)}>
                      {s.tables.resetRotation}
                    </PosButton>
                  </div>
                ) : null}
                {selectedElement.kind === "zone" ? (
                  <>
                    <div>
                      <p className="text-[11px] font-medium text-[var(--pos-text-dim)]">{s.tables.tone}</p>
                      <div className="mt-1.5 flex gap-1.5">
                        {ZONE_TONES.map((tone) => (
                          <button
                            key={tone}
                            type="button"
                            title={s.tables.tones[tone]}
                            aria-label={s.tables.tones[tone]}
                            onClick={() => updateDraftElement(selectedElement.id, { tone }, `tone-${selectedElement.id}`)}
                            className={cn(
                              "h-8 w-8 rounded-full border-2 transition",
                              (selectedElement.tone ?? "gold") === tone ? "border-[var(--pos-border-active)] shadow-[0_0_0_3px_var(--pos-accent-bg)]" : "border-transparent",
                            )}
                            style={{ backgroundColor: `rgba(${TONE_RGB[tone]},0.75)` }}
                          />
                        ))}
                      </div>
                    </div>
                    <Field label={s.tables.tintStrength}>
                      <input
                        type="range"
                        min={4}
                        max={60}
                        value={selectedElement.opacity ?? 14}
                        onChange={(event) => updateDraftElement(selectedElement.id, { opacity: Number(event.target.value) }, `opacity-${selectedElement.id}`)}
                        className="mt-2 w-full accent-[var(--pos-accent)]"
                      />
                    </Field>
                  </>
                ) : null}
                <div className="grid grid-cols-2 gap-1.5">
                  <PosButton className="min-h-9 text-xs" onClick={() => shiftLayer(-1)}>
                    <PosIcon name="layers" /> {s.tables.sendBackward}
                  </PosButton>
                  <PosButton className="min-h-9 text-xs" onClick={() => shiftLayer(1)}>
                    <PosIcon name="layers" /> {s.tables.bringForward}
                  </PosButton>
                </div>
                <label className="flex min-h-10 items-center gap-2 rounded-xl border border-[var(--pos-border)] px-3 text-sm text-[var(--pos-text)]">
                  <input
                    type="checkbox"
                    checked={Boolean(selectedElement.locked)}
                    onChange={(event) => updateDraftElement(selectedElement.id, { locked: event.target.checked }, `lock-${selectedElement.id}`)}
                  />
                  <PosIcon name={selectedElement.locked ? "lock" : "unlock"} className="h-4 w-4 text-[var(--pos-accent)]" /> {s.tables.locked}
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <PosButton className="min-h-10 text-xs" onClick={duplicateSelected}>
                    <PosIcon name="copy" /> {s.tables.duplicate}
                  </PosButton>
                  <PosButton variant="danger" className="min-h-10 text-xs" onClick={deleteSelected}>
                    <PosIcon name="trash" /> {s.tables.delete}
                  </PosButton>
                </div>
              </div>
            </div>
          ) : selected ? (
            <div className="flex min-h-0 flex-1 flex-col">
              <div className="flex items-center justify-between gap-2 border-b border-[var(--pos-border)] px-4 py-3.5">
                <h2 className="bar-pos-serif truncate text-xl text-[var(--pos-text)]">{selected.name}</h2>
                <PosBadge tone={selectedStatus ? STATUS_STYLE[selectedStatus].tone : "dim"}>
                  {s.tables.statusPreview}: {selectedStatus ? s.tables.statuses[selectedStatus] : "—"}
                </PosBadge>
              </div>
              <div className="grid gap-2.5 px-4 py-3">
                <Field label={s.tables.tableName}>
                  <input
                    value={selected.name}
                    onChange={(event) => updateDraftTable(selected.id, { name: event.target.value }, `name-${selected.id}`)}
                    className={INPUT_CLS}
                  />
                </Field>
                <div className="grid grid-cols-2 gap-2">
                  <Field label={s.tables.areaField}>
                    <select
                      value={selected.area}
                      onChange={(event) => updateDraftTable(selected.id, { area: event.target.value as BarPosTableArea }, `area-${selected.id}`)}
                      className={INPUT_CLS}
                    >
                      {AREAS.map((key) => (
                        <option key={key} value={key}>
                          {s.areas[key]}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label={s.tables.tableCapacity}>
                    <span className="mt-1 flex h-10 items-stretch overflow-hidden rounded-xl border border-[var(--pos-border)]">
                      <button
                        type="button"
                        aria-label="−"
                        className="w-10 shrink-0 text-lg text-[var(--pos-text-dim)] transition hover:bg-[var(--pos-card)] hover:text-[var(--pos-text)]"
                        onClick={() => updateDraftTable(selected.id, { capacity: clamp(selected.capacity - 1, 1, 40) }, `cap-${selected.id}`)}
                      >
                        −
                      </button>
                      <span className="flex min-w-0 flex-1 items-center justify-center text-sm font-semibold tabular-nums text-[var(--pos-text)]">
                        {selected.capacity}
                      </span>
                      <button
                        type="button"
                        aria-label="+"
                        className="w-10 shrink-0 text-lg text-[var(--pos-text-dim)] transition hover:bg-[var(--pos-card)] hover:text-[var(--pos-text)]"
                        onClick={() => updateDraftTable(selected.id, { capacity: clamp(selected.capacity + 1, 1, 40) }, `cap-${selected.id}`)}
                      >
                        +
                      </button>
                    </span>
                  </Field>
                </div>
                <div>
                  <p className="text-[11px] font-medium text-[var(--pos-text-dim)]">{s.tables.tableShape}</p>
                  <div className="mt-1.5 grid grid-cols-4 gap-1.5">
                    {SHAPES.map((shape) => (
                      <button
                        key={shape}
                        type="button"
                        title={s.tables.shapes[shape]}
                        onClick={() => applyShape(shape)}
                        className={cn(
                          "flex flex-col items-center gap-0.5 rounded-xl border px-1 py-1.5 text-[9px] font-medium transition",
                          (selected.shape ?? "round") === shape
                            ? "border-[var(--pos-border-active)] bg-[var(--pos-accent-bg)] text-[var(--pos-accent-text)]"
                            : "border-[var(--pos-border)] text-[var(--pos-text-dim)] hover:border-[var(--pos-border-strong)] hover:text-[var(--pos-text)]",
                        )}
                      >
                        <ShapeGlyph shape={shape} />
                        <span className="max-w-full truncate">{s.tables.shapes[shape]}</span>
                      </button>
                    ))}
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <NumField
                    label={s.tables.width}
                    value={Math.round(pxW(selected.w ?? 16))}
                    min={tableMinPx(selected.shape ?? "round").w}
                    max={TABLE_MAX_W_PX}
                    onChange={(px) => {
                      const patch: Partial<BarPosTable> = { w: pctW(px) };
                      if (LOCKED_SHAPES.has(selected.shape ?? "round")) patch.h = pctH(px);
                      updateDraftTable(selected.id, patch, `w-${selected.id}`);
                    }}
                  />
                  <NumField
                    label={s.tables.height}
                    value={Math.round(pxH(selected.h ?? 16))}
                    min={tableMinPx(selected.shape ?? "round").h}
                    max={TABLE_MAX_H_PX}
                    onChange={(px) => {
                      const patch: Partial<BarPosTable> = { h: pctH(px) };
                      if (LOCKED_SHAPES.has(selected.shape ?? "round")) patch.w = pctW(px);
                      updateDraftTable(selected.id, patch, `h-${selected.id}`);
                    }}
                  />
                  <NumField
                    label={s.tables.rotation}
                    value={selected.rotation ?? 0}
                    min={-180}
                    max={180}
                    step={5}
                    onChange={(deg) => updateDraftTable(selected.id, { rotation: normalizeAngle(deg) }, `rotf-${selected.id}`)}
                  />
                  <Field label={s.tables.zone}>
                    <input
                      value={selected.zone ?? ""}
                      list="bar-pos-zone-names"
                      onChange={(event) => updateDraftTable(selected.id, { zone: event.target.value || null }, `zone-${selected.id}`)}
                      className={INPUT_CLS}
                    />
                    <datalist id="bar-pos-zone-names">
                      {zoneNamesInArea.map((name) => (
                        <option key={name} value={name} />
                      ))}
                    </datalist>
                  </Field>
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  <PosButton className="min-h-9 px-1 text-xs" onClick={() => rotateSelected(-15)}>
                    <PosIcon name="undo" /> {s.tables.rotateLeft}
                  </PosButton>
                  <PosButton className="min-h-9 px-1 text-xs" onClick={() => rotateSelected(15)}>
                    <PosIcon name="redo" /> {s.tables.rotateRight}
                  </PosButton>
                  <PosButton className="min-h-9 px-1 text-xs" onClick={() => updateDraftTable(selected.id, { rotation: 0 }, `rot0-${selected.id}`)}>
                    {s.tables.resetRotation}
                  </PosButton>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <PosButton className="min-h-9 text-xs" onClick={() => shiftLayer(-1)}>
                    <PosIcon name="layers" /> {s.tables.sendBackward}
                  </PosButton>
                  <PosButton className="min-h-9 text-xs" onClick={() => shiftLayer(1)}>
                    <PosIcon name="layers" /> {s.tables.bringForward}
                  </PosButton>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <PosButton className="min-h-9 text-xs" onClick={resetSelectedSize}>
                    <PosIcon name="frame" /> {s.tables.resetSize}
                  </PosButton>
                  <label className="flex min-h-9 items-center justify-center gap-2 rounded-xl border border-[var(--pos-border)] px-2 text-xs text-[var(--pos-text)]">
                    <input
                      type="checkbox"
                      checked={Boolean(selected.locked)}
                      onChange={(event) => updateDraftTable(selected.id, { locked: event.target.checked }, `lock-${selected.id}`)}
                    />
                    <PosIcon name={selected.locked ? "lock" : "unlock"} className="h-4 w-4 text-[var(--pos-accent)]" /> {s.tables.locked}
                  </label>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <PosButton className="min-h-10 text-xs" onClick={duplicateSelected}>
                    <PosIcon name="copy" /> {s.tables.duplicate}
                  </PosButton>
                  <PosButton variant="danger" className="min-h-10 text-xs" onClick={deleteSelected}>
                    <PosIcon name="trash" /> {s.tables.delete}
                  </PosButton>
                </div>
              </div>
            </div>
          ) : (
            <div className="flex min-h-0 flex-1 flex-col">
              <div className="flex items-center justify-between gap-2 border-b border-[var(--pos-border)] px-4 py-3.5">
                <h2 className="bar-pos-serif text-xl text-[var(--pos-text)]">{s.tables.layoutSummary}</h2>
                <PosBadge tone="gold">{s.areas[area]}</PosBadge>
              </div>
              <div className="grid gap-3 px-4 py-3">
                <div className="space-y-2 rounded-2xl border border-[var(--pos-border)] bg-[var(--pos-card)]/45 p-3">
                  <PosRow label={s.tables.tablesCount} value={areaTables.length} />
                  <PosRow label={s.tables.elementsCount} value={areaElements.length} />
                  <PosRow label={s.tables.totalCapacity} value={`${areaCapacity} ${s.tables.person}`} />
                </div>
                <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[var(--pos-text-dim)]">{s.tables.quickAdd}</p>
                <div className="grid grid-cols-2 gap-1.5">
                  <PosButton className="min-h-10 text-xs" onClick={() => addDraftTable()}>
                    <PosIcon name="plus" /> {s.tables.addTable}
                  </PosButton>
                  <PosButton className="min-h-10 text-xs" onClick={() => addElement("wall")}>
                    <PosIcon name="wall" /> {s.tables.addWall}
                  </PosButton>
                  <PosButton className="min-h-10 text-xs" onClick={() => addElement("zone")}>
                    <PosIcon name="map" /> {s.tables.addZone}
                  </PosButton>
                  <PosButton className="min-h-10 text-xs" onClick={() => addElement("label")}>
                    <PosIcon name="tag" /> {s.tables.addLabel}
                  </PosButton>
                </div>
                <p className="text-sm text-[var(--pos-text-dim)]">{s.tables.noSelectionHint}</p>
                <div className="space-y-2 rounded-2xl border border-[var(--pos-border)] bg-[var(--pos-card)]/45 p-3">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[var(--pos-text-dim)]">{s.tables.helpTitle}</p>
                  <p className="flex items-start gap-2 text-[12px] text-[var(--pos-text-dim)]">
                    <PosIcon name="move" className="mt-0.5 shrink-0 text-[var(--pos-accent)]" /> {s.tables.helpMove}
                  </p>
                  <p className="flex items-start gap-2 text-[12px] text-[var(--pos-text-dim)]">
                    <PosIcon name="frame" className="mt-0.5 shrink-0 text-[var(--pos-accent)]" /> {s.tables.helpResize}
                  </p>
                  <p className="flex items-start gap-2 text-[12px] text-[var(--pos-text-dim)]">
                    <PosIcon name="rotate" className="mt-0.5 shrink-0 text-[var(--pos-accent)]" /> {s.tables.helpRotate}
                  </p>
                  <p className="flex items-start gap-2 text-[12px] text-[var(--pos-text-dim)]">
                    <PosIcon name="check" className="mt-0.5 shrink-0 text-[var(--pos-accent)]" /> {s.tables.helpSave}
                  </p>
                </div>
              </div>
            </div>
          )
        ) : !selected ? (
          <p className="p-6 text-center text-sm text-[var(--pos-text-dim)]">{s.tables.selectPrompt}</p>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col">
            <div className="flex items-center justify-between gap-2 border-b border-[var(--pos-border)] px-4 py-3.5">
              <h2 className="bar-pos-serif text-xl text-[var(--pos-text)]">{selected.name}</h2>
              {selectedStatus ? <PosBadge tone={STATUS_STYLE[selectedStatus].tone}>{s.tables.statuses[selectedStatus]}</PosBadge> : null}
            </div>

            <div className="space-y-2 px-4 py-3">
              <PosRow label={s.tables.guestCount} value={`${selected.capacity} ${s.tables.person}`} />
              <PosRow label={s.tables.staff} value={ctrl.data.staff.name} />
              {selectedCheck ? (
                <>
                  <PosRow label={s.tables.openedAt} value={ctrl.formatTime(selectedCheck.openedAt)} />
                  <PosRow label={s.tables.openFor} value={openFor(selectedCheck.openedAt)} />
                  <div className="flex items-center justify-between border-t border-[var(--pos-border)] pt-2">
                    <span className="text-sm font-semibold">{s.tables.totalAmount}</span>
                    <span className="bar-pos-serif text-xl font-semibold tabular-nums text-[var(--pos-accent-text)]">
                      {money(selectedTotals?.grossCents ?? 0)}
                    </span>
                  </div>
                </>
              ) : (
                <p className="pt-1 text-sm text-[var(--pos-text-dim)]">{s.tables.emptyTableHint}</p>
              )}
            </div>

            {selectedCheck && selectedCheck.items.length > 0 ? (
              <div className="min-h-0 flex-1 overflow-auto border-t border-[var(--pos-border)] px-4 py-3">
                <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-[var(--pos-text-dim)]">{s.tables.orderSummary}</p>
                <ul className="space-y-1.5">
                  {selectedCheck.items.map((item) => (
                    <li key={item.id} className="flex items-center justify-between gap-2 text-sm">
                      <span className="min-w-0 truncate text-[var(--pos-text)]">{item.description}</span>
                      <span className="shrink-0 tabular-nums text-[var(--pos-text-dim)]">
                        {item.quantity} × <span className="text-[var(--pos-text)]">{money(item.lineGrossCents)}</span>
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            <div className="grid gap-2 border-t border-[var(--pos-border)] px-4 py-3.5">
              <PosButton
                variant="gold"
                className="min-h-12 text-base"
                onClick={() => {
                  ctrl.setCartTableName(selected.name);
                  ctrl.goto("order");
                }}
              >
                <PosIcon name="receipt" /> {s.tables.openOrder}
              </PosButton>
              <div className="grid grid-cols-2 gap-2">
                <PosButton
                  disabled={!selectedCheck || ctrl.busy}
                  onClick={() => {
                    if (!selectedCheck) return;
                    const next = window.prompt(s.tables.moveTable, selected.name);
                    if (next && next.trim() && next.trim() !== selected.name) void ctrl.moveCheck(selectedCheck.id, next.trim());
                  }}
                >
                  <PosIcon name="move" /> {s.tables.moveTable}
                </PosButton>
                <PosButton onClick={() => ctrl.toastErr(s.tables.comingSoon)}><PosIcon name="merge" /> {s.tables.merge}</PosButton>
                <PosButton onClick={() => ctrl.toastErr(s.tables.comingSoon)}><PosIcon name="split" /> {s.tables.split}</PosButton>
                <PosButton
                  disabled={!selectedCheck}
                  onClick={() => {
                    if (!selectedCheck) return;
                    ctrl.setPayCheckId(selectedCheck.id);
                    ctrl.goto("roomCharge");
                  }}
                >
                  <PosIcon name="bell" /> {s.tables.transferRoom}
                </PosButton>
              </div>
              <PosButton
                variant="danger"
                disabled={!selectedCheck}
                onClick={() => {
                  if (!selectedCheck) return;
                  ctrl.requestBill(selected.name);
                  ctrl.setPayCheckId(selectedCheck.id);
                  ctrl.goto("payments");
                }}
              >
                ✕ {s.tables.closeBill}
              </PosButton>
            </div>
          </div>
        )}
      </PosCard>
    </div>
  );
}
