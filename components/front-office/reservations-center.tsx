"use client";

// Reservations Center — selection-oriented data grid with the SHARED
// reservation-command registry (context menu, upper toolbar, bulk bar), typed
// advanced filters, configurable columns and persistent view profiles.
//
// Selection semantics live in lib/front-office/table-selection (pure, tested);
// command availability in lib/front-office/reservation-commands; the filter
// AST in lib/front-office/reservation-filters. This file is wiring + layout.

import { formatHotelDate, formatHotelDateRange } from "@/lib/dates/format";
import { translateActionMessage } from "@/lib/messages/action-messages";
import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useAppLanguage } from "@/components/i18n/language-context";
import type { AppLanguage } from "@/lib/i18n";
import {
  reservationCommandReason,
  reservationCommandText,
} from "@/lib/front-office/reservation-command-i18n";
import {
  reservationCenterEnumLabel,
  reservationCenterOperatorLabel,
  reservationsCenterStrings,
} from "@/lib/front-office/reservations-center-i18n";
import { useRealtimeSync } from "@/lib/supabase/use-realtime-sync";
import {
  commandsForContext,
  DEFAULT_TOOLBAR_FAVORITES,
  getReservationCommand,
  TOOLBAR_PINNABLE_COMMAND_IDS,
  type ReservationCommandContext,
} from "@/lib/front-office/reservation-commands";
import {
  ReservationCommandList,
  runReservationCommand,
  useReservationCommandRuntime,
} from "@/components/front-office/reservation-command-menu";
import {
  applyCheckboxToggle,
  applyRightClick,
  applyRowClick,
  applySelectAllVisible,
  EMPTY_SELECTION,
  pruneSelection,
  type TableSelectionState,
} from "@/lib/front-office/table-selection";
import {
  buildQuickView,
  countActiveConditions,
  emptyFilterGroup,
  evaluateFilterGroup,
  isFilterGroup,
  LIST_OPERATORS,
  nextFilterId,
  operatorsForField,
  RANGE_OPERATORS,
  RESERVATION_FILTER_FIELDS,
  RESERVATION_QUICK_VIEWS,
  VALUELESS_OPERATORS,
  type ReservationFilterCondition,
  type ReservationFilterGroup,
} from "@/lib/front-office/reservation-filters";
import {
  defaultViewProfileConfig,
  RESERVATION_COLUMNS,
  systemProfiles,
  type ReservationViewProfileConfig,
} from "@/lib/front-office/view-profiles";
import {
  deleteViewProfile,
  listViewProfiles,
  loadInitialLayout,
  renameViewProfile,
  saveCurrentLayout,
  saveViewProfile,
  setDefaultViewProfile,
  type StoredViewProfile,
} from "@/server/actions/view-profiles";
import { searchReservations } from "@/server/actions/reservation-search";
import {
  escapeRegExp,
  parseReservationQuery,
} from "@/lib/front-office/reservation-query";

// ---- types ------------------------------------------------------------------
export type ReservationRow = {
  id: string;
  status: string; // English enum
  checkIn: string;
  checkOut: string;
  nights: number;
  roomId: string | null;
  roomNumber: string | null;
  roomType: string | null;
  floor: number | null;
  hkStatus: string | null;
  guest: string;
  lastName: string;
  vip: boolean;
  blacklist: boolean;
  warning: boolean;
  hasNote: boolean;
  adults: number;
  children: number;
  balanceCents: number;
  channel: string;
  email: string;
  phone: string;
  createdAt: string | null;
  nationality: string | null;
  folioLocked: boolean;
};

type Tone = "accent" | "green" | "amber" | "red" | "purple" | "blue" | "gray";
const v = (t: Tone) => `var(--pms-${t})`;
const soft = (t: Tone) => `var(--pms-${t}-soft)`;

function statusMeta(
  status: string,
  ui: (typeof reservationsCenterStrings)["de"],
): { label: string; tok: Tone } {
  const tok: Tone =
    status === "confirmed" || status === "checked_in" ? "blue"
    : status === "cancelled" || status === "no_show" ? "red"
    : "gray";
  return { label: ui.statuses[status as keyof typeof ui.statuses] ?? status, tok };
}
function hkMeta(
  s: string | null,
  ui: (typeof reservationsCenterStrings)["de"],
): { label: string; tok: Tone } {
  switch (s) {
    case "clean": return { label: ui.housekeeping.clean, tok: "green" };
    case "dirty": return { label: ui.housekeeping.dirty, tok: "amber" };
    case "inspected": return { label: ui.housekeeping.inspected, tok: "blue" };
    case "out_of_order": return { label: ui.housekeeping.out_of_order, tok: "red" };
    default: return { label: ui.housekeeping.none, tok: "gray" };
  }
}

type GroupBy = "none" | "status" | "floor" | "channel" | "date";

// ---- filter-AST local edit helpers ------------------------------------------
function mapGroup(
  group: ReservationFilterGroup,
  fn: (node: ReservationFilterCondition) => ReservationFilterCondition | null,
): ReservationFilterGroup {
  return {
    ...group,
    conditions: group.conditions
      .map((node) => (isFilterGroup(node) ? mapGroup(node, fn) : fn(node)))
      .filter((node): node is ReservationFilterCondition | ReservationFilterGroup => node !== null),
  };
}
function addToGroup(
  group: ReservationFilterGroup,
  parentId: string,
  node: ReservationFilterCondition | ReservationFilterGroup,
): ReservationFilterGroup {
  if (group.id === parentId) return { ...group, conditions: [...group.conditions, node] };
  return {
    ...group,
    conditions: group.conditions.map((child) =>
      isFilterGroup(child) ? addToGroup(child, parentId, node) : child,
    ),
  };
}
function removeGroupNode(group: ReservationFilterGroup, id: string): ReservationFilterGroup {
  return {
    ...group,
    conditions: group.conditions
      .filter((node) => node.id !== id)
      .map((node) => (isFilterGroup(node) ? removeGroupNode(node, id) : node)),
  };
}
function setCombinator(group: ReservationFilterGroup, id: string, combinator: "and" | "or"): ReservationFilterGroup {
  if (group.id === id) return { ...group, combinator };
  return {
    ...group,
    conditions: group.conditions.map((node) =>
      isFilterGroup(node) ? setCombinator(node, id, combinator) : node,
    ),
  };
}

const DENSITY_PAD: Record<string, string> = { compact: "6px 12px", standard: "8px 12px", comfortable: "10px 12px" };
const DENSITY_FS: Record<string, string> = { compact: "12px", standard: "12.5px", comfortable: "13px" };
const LOAD_CAP = 2000;

function describeConditionLocalized(
  condition: ReservationFilterCondition,
  language: AppLanguage,
) {
  const ui = reservationsCenterStrings[language];
  const field = RESERVATION_FILTER_FIELDS.find((item) => item.id === condition.field);
  const fieldLabel = ui.fields[condition.field] ?? field?.label ?? condition.field;
  const opLabel = reservationCenterOperatorLabel(language, condition.operator);
  if (VALUELESS_OPERATORS.has(condition.operator)) return `${fieldLabel}: ${opLabel}`;
  if (LIST_OPERATORS.has(condition.operator)) {
    const list = Array.isArray(condition.value) ? condition.value.map(String) : [];
    const labels = list.map((value) =>
      field?.options
        ? reservationCenterEnumLabel(language, condition.field, value)
        : value,
    );
    return `${fieldLabel} ${opLabel}: ${labels.join(", ")}`;
  }
  const money = field?.type === "money";
  const format = (value: unknown) =>
    money ? String(Number(value ?? 0) / 100) : field?.type === "date" ? formatHotelDate(String(value ?? ""), language) : String(value ?? "");
  if (RANGE_OPERATORS.has(condition.operator)) {
    return `${fieldLabel} ${opLabel} ${format(condition.value)} – ${format(condition.valueTo)}`;
  }
  if (condition.operator === "last_n_days") {
    return `${fieldLabel}: ${opLabel.replace("N", String(condition.value ?? ""))}`;
  }
  const value = String(condition.value ?? "");
  const valueLabel = field?.options
    ? reservationCenterEnumLabel(language, condition.field, value)
    : format(condition.value);
  return `${fieldLabel} ${opLabel} ${valueLabel}`;
}

export function ReservationsCenter({
  rows,
  today,
  currency = "EUR",
  hotelId,
  currentUserRole = "",
}: {
  rows: ReservationRow[];
  today: string;
  currency?: string;
  hotelId?: string;
  currentUserRole?: string;
}) {
  const router = useRouter();
  const language = useAppLanguage();
  const ui = reservationsCenterStrings[language];
  useRealtimeSync({
    hotelId: hotelId ?? "",
    enabled: Boolean(hotelId),
    tables: ["reservations", "reservation_guests", "rooms", "payments"],
  });
  const [opening, startOpening] = useTransition();
  const searchRef = useRef<HTMLInputElement>(null);
  const flatIdsRef = useRef<string[]>([]);
  const tableRef = useRef<HTMLDivElement>(null);

  // ── view configuration (columns/sort/filters/density/groupBy/favorites) ────
  const [config, setConfig] = useState<ReservationViewProfileConfig>(() => defaultViewProfileConfig());
  const [baseline, setBaseline] = useState<ReservationViewProfileConfig>(() => defaultViewProfileConfig());
  const [activeProfileId, setActiveProfileId] = useState<string>("sys-front-desk");
  const [storedProfiles, setStoredProfiles] = useState<StoredViewProfile[]>([]);
  const sysProfiles = useMemo(
    () =>
      systemProfiles(today).map((profile) => ({
        ...profile,
        name: ui.systemProfiles[profile.id] ?? profile.name,
      })),
    [today, ui],
  );
  const configLoadedRef = useRef(false);
  const autosaveTimer = useRef<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const [initial, list] = await Promise.all([loadInitialLayout(), listViewProfiles()]);
      if (cancelled) return;
      if (list.ok) setStoredProfiles(list.profiles.filter((p) => p.name !== "__current__"));
      if (initial.current) {
        setConfig(initial.current);
        setBaseline(initial.current);
        setActiveProfileId("__current__");
      } else if (initial.defaultProfileId && list.ok) {
        const def = list.profiles.find((p) => p.id === initial.defaultProfileId);
        if (def) {
          setConfig(def.config);
          setBaseline(def.config);
          setActiveProfileId(def.id);
        }
      }
      configLoadedRef.current = true;
    })();
    return () => { cancelled = true; };
  }, []);

  // Debounced autosave of the current layout (never per drag pixel).
  useEffect(() => {
    if (!configLoadedRef.current) return;
    if (autosaveTimer.current) window.clearTimeout(autosaveTimer.current);
    autosaveTimer.current = window.setTimeout(() => {
      void saveCurrentLayout(config);
    }, 1500);
    return () => {
      if (autosaveTimer.current) window.clearTimeout(autosaveTimer.current);
    };
  }, [config]);

  const dirty = useMemo(() => JSON.stringify(config) !== JSON.stringify(baseline), [config, baseline]);
  const filters = config.filters;
  const density = config.density;
  const groupBy = (config.groupBy ?? "none") as GroupBy;
  const sort = useMemo(
    () => config.sort[0] ?? { field: "giris", direction: "desc" as const },
    [config.sort],
  );
  const favorites = (config.toolbarFavorites?.length ? config.toolbarFavorites : DEFAULT_TOOLBAR_FAVORITES)
    .map((id) => getReservationCommand(id))
    .filter(Boolean);

  const patchConfig = useCallback((patch: Partial<ReservationViewProfileConfig>) => {
    setConfig((current) => ({ ...current, ...patch }));
  }, []);

  // ── search / quick filters ─────────────────────────────────────────────────
  const [search, setSearch] = useState("");
  const [fStatus, setFStatus] = useState("all");
  const [fRoom, setFRoom] = useState("");
  const [fGuest, setFGuest] = useState("");
  const [activeQuickView, setActiveQuickView] = useState<string>("all");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [colsOpen, setColsOpen] = useState(false);
  const [profilesOpen, setProfilesOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);

  // ── server search (capped-list escape hatch) ───────────────────────────────
  const [serverResult, setServerResult] = useState<{
    rows: ReservationRow[];
    total: number;
    exactTotal: boolean;
    hasMore: boolean;
  } | null>(null);
  const [serverPending, setServerPending] = useState(false);

  // ── selection + context menu ───────────────────────────────────────────────
  const [selection, setSelection] = useState<TableSelectionState>(EMPTY_SELECTION);
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number; targetIds: string[] } | null>(null);
  const [cursor, setCursor] = useState(-1);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [toast, setToast] = useState<{ msg: string; tok: Tone } | null>(null);
  const toastTimer = useRef<number | null>(null);

  const showToast = useCallback((msg: string, tok: Tone = "green") => {
    setToast({ msg: translateActionMessage(msg, language), tok });
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 2600);
  }, [language]);

  const money = useMemo(() => {
    const fmt = new Intl.NumberFormat(language === "tr" ? "tr-TR" : language === "en" ? "en-GB" : "de-AT", { style: "currency", currency });
    return (cents: number) => fmt.format(cents / 100);
  }, [currency, language]);

  const open = useCallback(
    (id: string, tabId?: string) => {
      startOpening(() => {
        router.push(`/reservations?selected=${id}${tabId ? `&tab=${tabId}` : ""}`);
      });
    },
    [router],
  );

  const workingRows = serverResult ? serverResult.rows : rows;
  const rowById = useMemo(() => new Map(workingRows.map((r) => [r.id, r])), [workingRows]);

  // Selection survives refreshes but never references vanished rows.
  useEffect(() => {
    setSelection((state) => pruneSelection(state, new Set(workingRows.map((r) => r.id))));
  }, [workingRows]);

  const runtime = useReservationCommandRuntime({
    onMutated: () => router.refresh(),
    resolveCsvRows: (ids) =>
      ids
        .map((id) => rowById.get(id))
        .filter((r): r is ReservationRow => Boolean(r))
        .map((r) => ({
          id: r.id,
          guest: r.guest,
          roomNumber: r.roomNumber,
          checkIn: r.checkIn,
          checkOut: r.checkOut,
          nights: r.nights,
          status: statusMeta(r.status, ui).label,
          channel: r.channel,
          balanceCents: r.balanceCents,
        })),
  });

  const buildCtx = useCallback(
    (ids: string[]): ReservationCommandContext => ({
      hotelId: hotelId ?? "",
      reservationIds: ids,
      reservations: ids
        .map((id) => rowById.get(id))
        .filter((r): r is ReservationRow => Boolean(r))
        .map((r) => ({
          id: r.id,
          status: r.status,
          checkIn: r.checkIn,
          checkOut: r.checkOut,
          roomId: r.roomId,
          roomNumber: r.roomNumber,
          guestName: r.guest,
          email: r.email || null,
          phone: r.phone || null,
          balanceCents: r.balanceCents,
          folioLocked: r.folioLocked,
        })),
      surface: "reservations-table",
      currentUserRole,
      today,
    }),
    [hotelId, rowById, currentUserRole, today],
  );

  const onCommandResult = useCallback(
    (result: { ok: boolean; message?: string }) => {
      if (result.message) showToast(result.message, result.ok ? "green" : "red");
      else if (!result.ok) showToast(ui.operationFailed, "red");
    },
    [showToast],
  );

  // ── filtering + sorting + grouping ─────────────────────────────────────────
  const parsed = useMemo(() => parseReservationQuery(search), [search]);
  const list = useMemo(() => {
    const out = workingRows.filter((r) => {
      if (fStatus !== "all" && r.status !== fStatus) return false;
      if (fRoom.trim() && !(r.roomNumber ?? "").includes(fRoom.trim())) return false;
      if (fGuest.trim() && !r.guest.toLowerCase().includes(fGuest.trim().toLowerCase())) return false;
      if (!parsed.predicate(r, today)) return false;
      if (filters && !evaluateFilterGroup(r, filters, today)) return false;
      return true;
    });
    const dir = sort.direction === "asc" ? 1 : -1;
    const key = sort.field;
    out.sort((a, b) => {
      if (key === "misafir") {
        const av = a.lastName.toLowerCase();
        const bv = b.lastName.toLowerCase();
        return av < bv ? -dir : av > bv ? dir : 0;
      }
      const get = (r: ReservationRow): number | string =>
        key === "giris" ? r.checkIn
        : key === "cikis" ? r.checkOut
        : key === "oda" ? Number(r.roomNumber ?? 0)
        : key === "bakiye" ? r.balanceCents
        : key === "olusturma" ? (r.createdAt ?? "")
        : r.nights;
      const av = get(a); const bv = get(b);
      return av < bv ? -dir : av > bv ? dir : 0;
    });
    return config.pageSize ? out.slice(0, config.pageSize) : out;
  }, [workingRows, fStatus, fRoom, fGuest, parsed, today, sort, filters, config.pageSize]);

  const groups = useMemo(() => {
    if (groupBy === "none") return [{ key: "_", showHeader: false, label: "", tok: "gray" as Tone, items: list }];
    const keyOf = (r: ReservationRow): { key: string; label: string; tok: Tone } => {
      if (groupBy === "status") { const m = statusMeta(r.status, ui); return { key: r.status, label: m.label, tok: m.tok }; }
      if (groupBy === "floor") { const f = r.floor ?? (r.roomNumber ? Math.floor(Number(r.roomNumber) / 100) : 0); return { key: "f" + f, label: f ? ui.floor(f) : ui.noRoomAssigned, tok: "accent" }; }
      if (groupBy === "channel") return { key: r.channel || "—", label: r.channel || "—", tok: "blue" };
      return { key: "d" + r.checkIn, label: formatHotelDate(r.checkIn, language), tok: "accent" };
    };
    const map = new Map<string, { key: string; label: string; tok: Tone; items: ReservationRow[] }>();
    for (const r of list) {
      const g = keyOf(r);
      if (!map.has(g.key)) map.set(g.key, { ...g, items: [] });
      map.get(g.key)!.items.push(r);
    }
    return Array.from(map.values()).map((g) => ({ ...g, showHeader: true }));
  }, [list, groupBy, ui, language]);

  const ordered = useMemo(() => {
    const out: ReservationRow[] = [];
    for (const g of groups) {
      if (g.showHeader && collapsed[g.key]) continue;
      out.push(...g.items);
    }
    return out;
  }, [groups, collapsed]);
  flatIdsRef.current = ordered.map((r) => r.id);
  const cursorId = cursor >= 0 ? flatIdsRef.current[cursor] : null;
  const orderedIds = flatIdsRef.current;

  // ── columns (order, pins, widths) ──────────────────────────────────────────
  const visibleColumns = useMemo(() => {
    const byId = new Map(config.columns.map((c) => [c.id, c]));
    const orderedCols = [...config.columns]
      .sort((a, b) => a.order - b.order)
      .filter((c) => c.visible);
    const left = orderedCols.filter((c) => c.pin === "left");
    const right = orderedCols.filter((c) => c.pin === "right");
    const middle = orderedCols.filter((c) => !c.pin);
    const finalCols = [...left, ...middle, ...right];
    let leftOffset = 0;
    const meta = finalCols.map((c) => {
      const sourceDef = RESERVATION_COLUMNS.find((d) => d.id === c.id)!;
      const def = { ...sourceDef, label: ui.columnsMap[sourceDef.id] ?? sourceDef.label };
      const width = c.width ?? def.width;
      const entry = { state: byId.get(c.id)!, def, width, left: c.pin === "left" ? leftOffset : null, right: null as number | null };
      if (c.pin === "left") leftOffset += width;
      return entry;
    });
    let rightOffset = 0;
    for (let i = meta.length - 1; i >= 0; i -= 1) {
      if (meta[i].state.pin === "right") {
        meta[i].right = rightOffset;
        rightOffset += meta[i].width;
      }
    }
    return meta;
  }, [config.columns, ui]);

  const colTpl = visibleColumns
    .map((c) => (c.def.id === "misafir" ? `minmax(${c.width}px,1.6fr)` : `${c.width}px`))
    .join(" ");

  const stickyStyle = (c: (typeof visibleColumns)[number], bg: string): React.CSSProperties =>
    c.left != null
      ? { position: "sticky", left: c.left, zIndex: 3, background: bg }
      : c.right != null
        ? { position: "sticky", right: c.right, zIndex: 3, background: bg }
        : {};

  const visibleIds = ordered.map((r) => r.id);
  const allSel = visibleIds.length > 0 && visibleIds.every((i) => selection.selected.includes(i));
  const someSel = visibleIds.some((i) => selection.selected.includes(i));

  // ── keyboard ───────────────────────────────────────────────────────────────
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (document.activeElement?.tagName ?? "") as string;
      const typing = tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA";
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); searchRef.current?.focus(); return; }
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === "f") { e.preventDefault(); setFiltersOpen((o) => !o); return; }
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === "v") { e.preventDefault(); setProfilesOpen((o) => !o); return; }
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === "n") { e.preventDefault(); open("new"); return; }
      if (e.key === "/" && !typing) { e.preventDefault(); searchRef.current?.focus(); return; }
      if (e.key === "Escape") {
        if (ctxMenu) { setCtxMenu(null); return; }
        if (filtersOpen || colsOpen || profilesOpen || moreOpen) { setFiltersOpen(false); setColsOpen(false); setProfilesOpen(false); setMoreOpen(false); return; }
        if (selection.selected.length) { setSelection(EMPTY_SELECTION); return; }
        if (typing) searchRef.current?.blur();
        setCursor(-1);
        return;
      }
      if (typing) return;
      if (e.key === "ArrowDown") { e.preventDefault(); moveCursor(1); }
      else if (e.key === "ArrowUp") { e.preventDefault(); moveCursor(-1); }
      else if (e.key === "Enter") {
        const id = selection.selected.length === 1 ? selection.selected[0] : flatIdsRef.current[cursor];
        if (id) open(id);
      } else if (e.key === "F2") {
        const id = selection.selected.length === 1 ? selection.selected[0] : null;
        if (id) { e.preventDefault(); open(id); }
      } else if (e.key === "F10" && e.shiftKey) {
        // Context menu for the current selection at its row position.
        const id = selection.selected[0] ?? flatIdsRef.current[cursor];
        if (!id) return;
        e.preventDefault();
        const el = tableRef.current?.querySelector(`[data-row-id="${id}"]`) as HTMLElement | null;
        const rect = el?.getBoundingClientRect();
        setCtxMenu({
          x: rect ? rect.left + 80 : 200,
          y: rect ? rect.bottom : 200,
          targetIds: selection.selected.length ? [...selection.selected] : [id],
        });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ctxMenu, selection, cursor, filtersOpen, colsOpen, profilesOpen, moreOpen]);

  const moveCursor = (d: number) => {
    const n = flatIdsRef.current.length;
    if (!n) return;
    setCursor((c) => Math.max(0, Math.min(n - 1, c < 0 ? (d > 0 ? 0 : n - 1) : c + d)));
  };

  // ── profile actions ────────────────────────────────────────────────────────
  async function refreshProfiles() {
    const list = await listViewProfiles();
    if (list.ok) setStoredProfiles(list.profiles.filter((p) => p.name !== "__current__"));
  }
  function applyProfile(id: string, cfg: ReservationViewProfileConfig) {
    setConfig(cfg);
    setBaseline(cfg);
    setActiveProfileId(id);
    setActiveQuickView("all");
    setProfilesOpen(false);
  }
  async function handleSaveAs(scope: "personal" | "hotel") {
    const name = window.prompt(scope === "hotel" ? ui.hotelProfileNamePrompt : ui.profileNamePrompt);
    if (!name) return;
    const result = await saveViewProfile({ name, scope, config });
    if (result.ok) {
      showToast(ui.profileSaved(result.profile.name));
      setBaseline(config);
      setActiveProfileId(result.profile.id);
      await refreshProfiles();
    } else showToast(result.error, "red");
  }
  async function handleSaveActive() {
    const active = storedProfiles.find((p) => p.id === activeProfileId);
    if (!active) return handleSaveAs("personal");
    const result = await saveViewProfile({ id: active.id, name: active.name, scope: active.scope, isDefault: active.isDefault, config });
    if (result.ok) { showToast(ui.profileUpdated); setBaseline(config); await refreshProfiles(); }
    else showToast(result.error, "red");
  }

  // ── server search ──────────────────────────────────────────────────────────
  async function runServerSearch() {
    setServerPending(true);
    try {
      // The COMPLETE active search state goes to the server — advanced AST,
      // natural-language text and the basic status/room/guest controls — so
      // the server evaluates exactly what the operator sees.
      const result = await searchReservations({
        filter: filters ?? null,
        searchText: search,
        status: fStatus === "all" ? null : fStatus,
        room: fRoom,
        guest: fGuest,
      });
      if (!result.ok) { showToast(result.error, "red"); return; }
      setServerResult({
        // Rows arrive fully shaped (incl. the REAL roomId) — nothing is nulled.
        rows: result.rows.map((r) => ({
          ...r,
          roomId: r.roomId ?? null,
          createdAt: r.createdAt ?? null,
          nationality: r.nationality ?? null,
          folioLocked: Boolean(r.folioLocked),
        })),
        total: result.total,
        exactTotal: result.exactTotal,
        hasMore: result.hasMore,
      });
      showToast(
        result.exactTotal
          ? ui.serverSearchResult(result.total)
          : ui.serverSearchCapped(result.total),
        "blue",
      );
    } finally {
      setServerPending(false);
    }
  }

  // ── KPIs / chips ───────────────────────────────────────────────────────────
  const kpis = useMemo(() => {
    const inHouse = rows.filter((r) => r.status === "checked_in").length;
    const arrToday = rows.filter((r) => r.checkIn === today && (r.status === "confirmed" || r.status === "checked_in")).length;
    const depToday = rows.filter((r) => r.checkOut === today).length;
    const openBal = rows.filter((r) => r.balanceCents > 0 && r.status !== "cancelled").length;
    return [
      { label: ui.total, value: rows.length, tok: "accent" as Tone, view: "all" },
      { label: ui.arrivalsToday, value: arrToday, tok: "green" as Tone, view: "arrivals-today" },
      { label: ui.departuresToday, value: depToday, tok: "amber" as Tone, view: "departures-today" },
      { label: ui.inHouse, value: inHouse, tok: "blue" as Tone, view: "in-house" },
      { label: ui.openBalance, value: openBal, tok: "red" as Tone, view: "open-balances" },
    ];
  }, [rows, today, ui]);

  function applyQuickView(id: string) {
    setActiveQuickView(id);
    const group = buildQuickView(id, today);
    patchConfig({ filters: id === "all" ? null : group });
  }

  const activeConditionCount = filters ? countActiveConditions(filters) : 0;
  const singleSelected = selection.selected.length === 1 ? rowById.get(selection.selected[0]) ?? null : null;
  const selectedCtx = selection.selected.length ? buildCtx(selection.selected) : null;
  const bulkCommands = selection.selected.length > 1 && selectedCtx ? commandsForContext(selectedCtx) : [];
  const rowpad = DENSITY_PAD[density] ?? DENSITY_PAD.comfortable;
  const rowfs = DENSITY_FS[density] ?? DENSITY_FS.comfortable;
  const resultText = `${list.length} / ${workingRows.length} ${ui.reservationsUnit}`;
  const arrow = (k: string) => (sort.field === k ? (sort.direction === "asc" ? "▲" : "▼") : "↕");
  const setSortKey = (k: string) =>
    patchConfig({ sort: [{ field: k, direction: sort.field === k && sort.direction === "asc" ? "desc" : "asc" }] });

  // ── cell renderer (config-ordered) ─────────────────────────────────────────
  function renderCell(colId: string, r: ReservationRow, sel: boolean, colMeta: (typeof visibleColumns)[number], bg: string) {
    const sticky = stickyStyle(colMeta, bg);
    const base: React.CSSProperties = { padding: rowpad, fontSize: rowfs, ...sticky };
    switch (colId) {
      case "sel":
        return (
          <div key={colId} className="flex items-center pl-3.5" style={{ ...sticky }}>
            <span
              onMouseDown={(e) => { e.stopPropagation(); e.preventDefault(); setSelection((s) => applyCheckboxToggle(s, r.id)); }}
              className="flex h-[17px] w-[17px] flex-none cursor-pointer items-center justify-center rounded-[5px] border-[1.5px] text-[11px] text-white"
              style={{ borderColor: sel ? "var(--pms-accent)" : "var(--pms-border-strong)", background: sel ? "var(--pms-accent-fill)" : "transparent" }}
            >{sel ? "✓" : ""}</span>
          </div>
        );
      case "durum": {
        const sm = statusMeta(r.status, ui);
        return <div key={colId} className="flex items-center" style={base}><span className="whitespace-nowrap rounded-[20px] px-2.5 py-1 text-[11px] font-semibold" style={{ background: soft(sm.tok), color: v(sm.tok) }}>{sm.label}</span></div>;
      }
      case "giris": return <div key={colId} className="flex items-center tabular-nums text-[var(--pms-text-dim)]" style={base}>{formatHotelDate(r.checkIn, language)}</div>;
      case "cikis": return <div key={colId} className="flex items-center tabular-nums text-[var(--pms-text-dim)]" style={base}>{formatHotelDate(r.checkOut, language)}</div>;
      case "oda": return <div key={colId} className="flex items-center gap-1.5 font-semibold tabular-nums" style={base}><span className="text-[13px] text-[var(--pms-accent)]">⌂</span>{r.roomNumber ?? "—"}</div>;
      case "misafir": {
        const flags: { t: Tone; title: string }[] = [];
        if (r.vip) flags.push({ t: "purple", title: "VIP" });
        if (r.hasNote) flags.push({ t: "red", title: ui.noteWarning });
        if (r.blacklist) flags.push({ t: "gray", title: ui.blacklist });
        const subIcon = r.email ? "✉" : r.phone ? "✆" : "#";
        const sub = r.email || r.phone || `ID ${r.id.slice(0, 8)}`;
        return (
          <div key={colId} className="flex min-w-0 flex-col justify-center gap-0.5" style={{ ...base }}>
            <div className="flex min-w-0 items-center gap-1.5">
              <span className="truncate text-[13.5px] font-semibold text-[var(--pms-accent)]">{r.guest}</span>
              {flags.map((f, i) => <span key={i} title={f.title} className="h-2 w-2 flex-none rounded-full" style={{ background: v(f.t) }} />)}
            </div>
            <div className="flex items-center gap-1.5 text-[11px] text-[var(--pms-text-faint)]"><span>{subIcon}</span><span className="truncate">{sub}</span></div>
          </div>
        );
      }
      case "gece": return <div key={colId} className="flex items-center justify-center tabular-nums" style={base}>{r.nights}</div>;
      case "yet": return <div key={colId} className="flex items-center justify-center tabular-nums text-[var(--pms-text-dim)]" style={base}>{r.adults}</div>;
      case "cocuk": return <div key={colId} className="flex items-center justify-center tabular-nums text-[var(--pms-text-dim)]" style={base}>{r.children}</div>;
      case "kanal": return <div key={colId} className="flex items-center truncate text-xs text-[var(--pms-text-dim)]" style={base}>{r.channel}</div>;
      case "bakiye": return <div key={colId} className="flex items-center justify-end font-semibold tabular-nums" style={{ ...base, color: r.balanceCents > 0 ? "var(--pms-red)" : "var(--pms-text-faint)" }}>{r.balanceCents > 0 ? money(r.balanceCents) : "—"}</div>;
      case "hk": {
        const hk = hkMeta(r.hkStatus, ui);
        return <div key={colId} className="flex items-center justify-end" style={base}><span className="whitespace-nowrap rounded-[7px] px-2.5 py-1 text-[11px] font-semibold" style={{ background: soft(hk.tok), color: v(hk.tok) }}>{hk.label}</span></div>;
      }
      case "kat": return <div key={colId} className="flex items-center justify-center tabular-nums text-[var(--pms-text-dim)]" style={base}>{r.floor ?? "—"}</div>;
      case "odatipi": return <div key={colId} className="flex items-center truncate text-xs text-[var(--pms-text-dim)]" style={base}>{r.roomType ?? "—"}</div>;
      case "eposta": return <div key={colId} className="flex items-center truncate text-xs text-[var(--pms-text-dim)]" style={base}>{r.email || "—"}</div>;
      case "telefon": return <div key={colId} className="flex items-center truncate text-xs tabular-nums text-[var(--pms-text-dim)]" style={base}>{r.phone || "—"}</div>;
      case "uyruk": return <div key={colId} className="flex items-center text-xs text-[var(--pms-text-dim)]" style={base}>{r.nationality ?? "—"}</div>;
      case "olusturma": return <div key={colId} className="flex items-center tabular-nums text-xs text-[var(--pms-text-dim)]" style={base}>{formatHotelDate(r.createdAt, language) || "—"}</div>;
      case "kilit": return <div key={colId} className="flex items-center justify-center" style={base}>{r.folioLocked ? "🔒" : "—"}</div>;
      case "islem":
        return (
          <div key={colId} className="flex items-center justify-end gap-1 pr-3" style={{ ...sticky }}>
            <button onMouseDown={(e) => { e.stopPropagation(); }} onClick={(e) => { e.stopPropagation(); open(r.id); }} title={ui.open} className="h-7 w-7 rounded-[7px] border border-[var(--pms-border)] bg-[var(--pms-card2)] text-[13px] text-[var(--pms-text-dim)]">▤</button>
            <button onMouseDown={(e) => { e.stopPropagation(); }} onClick={(e) => { e.stopPropagation(); open(r.id, "folio"); }} title={ui.folio} className="h-7 w-7 rounded-[7px] border border-[var(--pms-border)] bg-[var(--pms-card2)] text-[13px] text-[var(--pms-text-dim)]">≣</button>
            <button
              onMouseDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
                const { state, targetIds } = applyRightClick(selection, r.id);
                setSelection(state);
                setCtxMenu({ x: rect.left - 200, y: rect.bottom + 4, targetIds });
              }}
              title={ui.moreActions}
              className="h-7 w-7 rounded-[7px] border border-[var(--pms-border)] bg-[var(--pms-card2)] text-[13px] text-[var(--pms-text-dim)]"
            >⋯</button>
          </div>
        );
      default: return <div key={colId} style={base} />;
    }
  }

  // ─────────────────────────────────────────────────────────────────────────
  return (
    <div className="flex flex-col gap-3 text-[var(--pms-text)]">
      {/* title */}
      <div className="flex items-end justify-between">
        <div>
          <div className="text-[11px] font-bold uppercase tracking-[1.4px] text-[var(--pms-accent)]">{ui.frontOffice}</div>
          <div className="mt-0.5 text-[26px] font-bold tracking-[0.2px]">{ui.title}</div>
        </div>
        <div className="text-xs text-[var(--pms-text-dim)]">{resultText}</div>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
        {kpis.map((k) => (
          <button
            key={k.label}
            type="button"
            onClick={() => applyQuickView(k.view)}
            className="rounded-[13px] border bg-[var(--pms-card)] p-[14px_16px] text-left transition hover:border-[var(--pms-border-strong)]"
            style={{ borderColor: activeQuickView === k.view && k.view !== "all" ? "var(--pms-accent)" : "var(--pms-border)" }}
          >
            <div className="mb-2 flex items-center gap-2">
              <span className="h-2 w-2 rounded-full" style={{ background: v(k.tok), boxShadow: `0 0 0 3px ${soft(k.tok)}` }} />
              <span className="text-[10.5px] uppercase tracking-[0.7px] text-[var(--pms-text-dim)]">{k.label}</span>
            </div>
            <div className="text-[26px] font-bold leading-none tabular-nums">{k.value}</div>
          </button>
        ))}
      </div>

      {/* smart search */}
      <div className="rounded-[14px] border border-[var(--pms-border-strong)] bg-[var(--pms-card)] p-1">
        <div className="flex items-center gap-3 px-3 py-2">
          <span className="text-[17px] text-[var(--pms-accent)]">✦</span>
          <input
            ref={searchRef}
            value={search}
            onChange={(e) => { setSearch(e.target.value); setCursor(-1); }}
            placeholder={ui.searchPlaceholder}
            className="flex-1 border-none bg-transparent text-sm outline-none placeholder:text-[var(--pms-text-faint)]"
          />
          <span className="rounded-md border border-[var(--pms-border-strong)] px-1.5 py-0.5 text-[10px] text-[var(--pms-text-dim)]">/</span>
          {search ? (
            <button type="button" onClick={() => setSearch("")} className="h-6 w-6 rounded-md bg-[var(--pms-card2)] text-[var(--pms-text-dim)]">✕</button>
          ) : null}
        </div>
        {parsed.tokens.length ? (
          <div className="flex flex-wrap items-center gap-2 px-3 pb-2.5 pt-0.5">
            <span className="text-[11px] text-[var(--pms-text-faint)]">{ui.understood}</span>
            {parsed.tokens.map((tk) => (
              <span key={tk.label} className="flex items-center gap-1.5 rounded-[7px] bg-[var(--pms-accent-soft)] py-0.5 pl-2.5 pr-1 text-xs font-semibold text-[var(--pms-accent)]">
                {tk.label}
                <span
                  onMouseDown={(e) => { e.preventDefault(); const re = new RegExp(escapeRegExp(tk.phrase), "ig"); setSearch((q) => q.replace(re, " ").replace(/\s+/g, " ").trim()); }}
                  className="flex h-4 w-4 cursor-pointer items-center justify-center rounded-[5px] bg-black/10"
                >✕</span>
              </span>
            ))}
          </div>
        ) : null}
      </div>

      {/* ── STICKY UPPER TOOLBAR ─────────────────────────────────────────── */}
      <div className="sticky top-0 z-30 rounded-[14px] border border-[var(--pms-border-strong)] bg-[var(--pms-panel)] p-2 shadow-sm">
        {!selection.selected.length ? (
          <div className="flex flex-wrap items-center gap-1.5">
            <button type="button" onClick={() => open("new")} className="flex h-[34px] items-center gap-1.5 rounded-[9px] bg-[var(--pms-accent-fill)] px-3.5 text-[12.5px] font-bold text-white">＋ {ui.newReservation}</button>
            <div className="relative">
              <button type="button" onClick={() => { setProfilesOpen((o) => !o); setColsOpen(false); setMoreOpen(false); }} className="flex h-[34px] items-center gap-1.5 rounded-[9px] border border-[var(--pms-border-strong)] bg-[var(--pms-card2)] px-3 text-[12.5px] font-semibold">
                ▧ {sysProfiles.find((p) => p.id === activeProfileId)?.name ?? storedProfiles.find((p) => p.id === activeProfileId)?.name ?? ui.view}
                {dirty ? <span title={ui.unsavedChanges} className="h-1.5 w-1.5 rounded-full bg-[var(--pms-amber)]" /> : null}
                ⌄
              </button>
              {profilesOpen ? (
                <ProfileMenu
                  sysProfiles={sysProfiles}
                  storedProfiles={storedProfiles}
                  activeProfileId={activeProfileId}
                  dirty={dirty}
                  canHotelScope={currentUserRole === "owner" || currentUserRole === "manager"}
                  onApply={applyProfile}
                  onSave={handleSaveActive}
                  onSaveAs={handleSaveAs}
                  onRename={async (p) => {
                    const name = window.prompt(ui.renamePrompt, p.name);
                    if (!name) return;
                    const res = await renameViewProfile(p.id, name);
                    if (!res.ok) showToast(res.error ?? ui.profileRenameFailed, "red");
                    await refreshProfiles();
                  }}
                  onDuplicate={async (p) => {
                    const res = await saveViewProfile({ name: ui.copyName(p.name), scope: "personal", config: p.config });
                    if (!res.ok) showToast(res.error, "red");
                    await refreshProfiles();
                  }}
                  onSetDefault={async (p, def) => { await setDefaultViewProfile(p.id, def); await refreshProfiles(); }}
                  onDelete={async (p) => {
                    if (!window.confirm(ui.deleteProfileConfirm(p.name))) return;
                    await deleteViewProfile(p.id);
                    if (activeProfileId === p.id) applyProfile("sys-front-desk", sysProfiles[0].config);
                    await refreshProfiles();
                  }}
                  onRevert={() => { setConfig(baseline); setProfilesOpen(false); }}
                  onReset={() => applyProfile("sys-front-desk", defaultViewProfileConfig())}
                  onClose={() => setProfilesOpen(false)}
                />
              ) : null}
            </div>
            <button type="button" onClick={() => setFiltersOpen((o) => !o)} className="flex h-[34px] items-center gap-1.5 rounded-[9px] border px-3 text-[12.5px] font-semibold" style={{ borderColor: activeConditionCount ? "var(--pms-accent)" : "var(--pms-border-strong)", background: "var(--pms-card2)", color: activeConditionCount ? "var(--pms-accent)" : undefined }}>
              ⚙ {ui.filters}{activeConditionCount ? ` (${activeConditionCount})` : ""}
            </button>
            <button type="button" onClick={() => { setColsOpen((o) => !o); setProfilesOpen(false); }} className="flex h-[34px] items-center gap-1.5 rounded-[9px] border border-[var(--pms-border-strong)] bg-[var(--pms-card2)] px-3 text-[12.5px] font-semibold">⚏ {ui.columns}</button>
            <select
              value={groupBy}
              onChange={(e) => patchConfig({ groupBy: e.target.value })}
              className="h-[34px] rounded-[9px] border border-[var(--pms-border-strong)] bg-[var(--pms-card2)] px-2.5 text-[12.5px] font-semibold outline-none"
            >
              <option value="none">{ui.groupNone}</option>
              <option value="status">{ui.groupStatus}</option>
              <option value="floor">{ui.groupFloor}</option>
              <option value="channel">{ui.groupChannel}</option>
              <option value="date">{ui.groupDate}</option>
            </select>
            <button type="button" title={ui.density} onClick={() => patchConfig({ density: density === "comfortable" ? "standard" : density === "standard" ? "compact" : "comfortable" })} className="h-[34px] w-9 rounded-[9px] border border-[var(--pms-border-strong)] bg-[var(--pms-card2)] text-sm">{density === "comfortable" ? "▤" : density === "standard" ? "▥" : "▦"}</button>
            <button type="button" title={ui.refresh} onClick={() => { setServerResult(null); router.refresh(); }} className="h-[34px] w-9 rounded-[9px] border border-[var(--pms-border-strong)] bg-[var(--pms-card2)] text-sm">⟳</button>
            <div className="relative ml-auto">
              <button type="button" onClick={() => { setMoreOpen((o) => !o); }} className="flex h-[34px] items-center gap-1 rounded-[9px] border border-[var(--pms-border-strong)] bg-[var(--pms-card2)] px-3 text-[12.5px] font-semibold">⋯ {ui.more}</button>
              {moreOpen ? (
                <div className="absolute right-0 top-10 z-40 w-56 rounded-[11px] border border-[var(--pms-border-strong)] bg-[var(--pms-panel)] p-1.5 shadow-[var(--pms-shadow)]">
                  {RESERVATION_QUICK_VIEWS.filter((q) => q.id !== "all").map((q) => (
                    <button key={q.id} type="button" onClick={() => { applyQuickView(q.id); setMoreOpen(false); }} className="flex w-full items-center rounded-md px-2.5 py-2 text-left text-[12.5px] hover:bg-[var(--pms-card)]">{ui.quickViews[q.id] ?? q.label}</button>
                  ))}
                </div>
              ) : null}
            </div>
          </div>
        ) : singleSelected ? (
          <div className="flex flex-wrap items-center gap-1.5">
            <div className="mr-1 min-w-0 max-w-[34ch]">
              <div className="truncate text-[13px] font-bold">{singleSelected.guest}</div>
              <div className="truncate text-[11px] text-[var(--pms-text-dim)]">
                #{singleSelected.id.slice(0, 8)} · {ui.room} {singleSelected.roomNumber ?? "—"} · {formatHotelDateRange(singleSelected.checkIn, singleSelected.checkOut, language)} · {statusMeta(singleSelected.status, ui).label}
              </div>
            </div>
            {selectedCtx
              ? favorites.map((command) => {
                  if (!command) return null;
                  const resolved = commandsForContext(selectedCtx).find((r) => r.command.id === command.id);
                  if (!resolved) return null;
                  return (
                    <button
                      key={command.id}
                      type="button"
                      disabled={!resolved.enabled}
                      title={reservationCommandReason(language, resolved.disabledReason) ?? reservationCommandText(language, command.id, { label: command.label }).label}
                      onClick={() => void runReservationCommand(command, selectedCtx, runtime, onCommandResult, language)}
                      className="flex h-[34px] items-center gap-1.5 rounded-[9px] border border-[var(--pms-border-strong)] bg-[var(--pms-card2)] px-3 text-[12.5px] font-semibold disabled:opacity-40"
                    >
                      {command.glyph} {(() => {
                        const text = reservationCommandText(language, command.id, {
                          label: command.label,
                          shortLabel: command.shortLabel,
                        });
                        return text.shortLabel ?? text.label;
                      })()}
                    </button>
                  );
                })
              : null}
            <div className="relative">
              <button
                type="button"
                onClick={(e) => {
                  const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
                  setCtxMenu({ x: rect.left, y: rect.bottom + 4, targetIds: [...selection.selected] });
                }}
                className="flex h-[34px] items-center gap-1 rounded-[9px] border border-[var(--pms-border-strong)] bg-[var(--pms-card2)] px-3 text-[12.5px] font-semibold"
              >⋯ {ui.more}</button>
            </div>
            <button type="button" onClick={() => setSelection(EMPTY_SELECTION)} title={ui.clearSelection} className="ml-auto h-[34px] w-[34px] rounded-[9px] border border-[var(--pms-border-strong)] bg-[var(--pms-card2)] text-sm text-[var(--pms-text-dim)]">✕</button>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-[13px] font-bold">{ui.selectedReservations(selection.selected.length)}</span>
            {bulkCommands.map(({ command, enabled, disabledReason }) => (
              <button
                key={command.id}
                type="button"
                disabled={!enabled}
                title={reservationCommandReason(language, disabledReason) ?? reservationCommandText(language, command.id, { label: command.label }).label}
                onClick={() => selectedCtx && void runReservationCommand(command, selectedCtx, runtime, onCommandResult, language)}
                className="flex h-[34px] items-center gap-1.5 rounded-[9px] px-3 text-[12.5px] font-semibold disabled:opacity-40"
                style={{ background: soft(command.destructive ? "red" : "green"), color: v(command.destructive ? "red" : "green") }}
              >
                {command.glyph} {(() => {
                  const text = reservationCommandText(language, command.id, {
                    label: command.label,
                    shortLabel: command.shortLabel,
                  });
                  return text.shortLabel ?? text.label;
                })()}
              </button>
            ))}
            <button type="button" onClick={() => setSelection(EMPTY_SELECTION)} title={ui.clearSelection} className="ml-auto h-[34px] w-[34px] rounded-[9px] border border-[var(--pms-border-strong)] bg-[var(--pms-card2)] text-sm text-[var(--pms-text-dim)]">✕</button>
          </div>
        )}
      </div>

      {/* quick chips + active filter chips */}
      <div className="flex flex-wrap items-center gap-2">
        {RESERVATION_QUICK_VIEWS.slice(0, 8).map((q) => {
          const on = activeQuickView === q.id && (q.id === "all" ? !filters : true);
          return (
            <button
              key={q.id}
              type="button"
              onClick={() => applyQuickView(q.id)}
              className="rounded-[20px] border px-3.5 py-1.5 text-[12.5px] font-semibold"
              style={{ background: on ? "var(--pms-accent-fill)" : "var(--pms-card2)", color: on ? "#fff" : "var(--pms-text-dim)", borderColor: on ? "var(--pms-accent)" : "var(--pms-border)" }}
            >{ui.quickViews[q.id] ?? q.label}</button>
          );
        })}
        {filters
          ? flattenConditions(filters).map((c) => (
              <span key={c.id} className="flex items-center gap-1.5 rounded-[7px] bg-[var(--pms-accent-soft)] py-1 pl-2.5 pr-1 text-xs font-semibold text-[var(--pms-accent)]" style={{ opacity: c.disabled ? 0.5 : 1 }}>
                {describeConditionLocalized(c, language)}
                <span
                  onMouseDown={(e) => { e.preventDefault(); patchConfig({ filters: pruneEmpty(removeGroupNode(filters, c.id)) }); setActiveQuickView("all"); }}
                  className="flex h-4 w-4 cursor-pointer items-center justify-center rounded-[5px] bg-black/10"
                >✕</span>
              </span>
            ))
          : null}
        {rows.length >= LOAD_CAP && !serverResult ? (
          <span className="ml-auto flex items-center gap-2 rounded-[9px] border border-[var(--pms-amber)] bg-[var(--pms-amber-soft)] px-2.5 py-1 text-[11.5px] font-semibold text-[var(--pms-amber)]">
            {ui.loadedLimit(LOAD_CAP)}
            <button type="button" disabled={serverPending} onClick={() => void runServerSearch()} className="rounded-md border border-[var(--pms-amber)] px-2 py-0.5 text-[11px] font-bold disabled:opacity-50">
              {serverPending ? ui.searching : ui.searchServer}
            </button>
          </span>
        ) : null}
        {serverResult ? (
          <span className="ml-auto flex items-center gap-2 rounded-[9px] border border-[var(--pms-blue)] bg-[var(--pms-blue-soft)] px-2.5 py-1 text-[11.5px] font-semibold text-[var(--pms-blue)]">
            {serverResult.exactTotal
              ? ui.serverResult(serverResult.total)
              : ui.serverResultCapped(serverResult.total)}
            {serverResult.hasMore ? ui.firstShown(serverResult.rows.length) : ""}
            <button type="button" onClick={() => setServerResult(null)} className="rounded-md border border-[var(--pms-blue)] px-2 py-0.5 text-[11px] font-bold">{ui.backLoaded}</button>
          </span>
        ) : null}
      </div>

      {/* advanced filter builder */}
      {filtersOpen ? (
        <FilterBuilder
          group={filters ?? emptyFilterGroup()}
          onChange={(group) => { patchConfig({ filters: countActiveConditions(group) || group.conditions.length ? group : null }); setActiveQuickView("all"); }}
          onClose={() => setFiltersOpen(false)}
        />
      ) : null}

      {/* column configuration panel */}
      {colsOpen ? (
        <ColumnPanel
          config={config}
          onChange={setConfig}
          onClose={() => setColsOpen(false)}
        />
      ) : null}

      {/* table */}
      <div ref={tableRef} className="pms-touch-scroll overflow-x-auto rounded-[14px] border border-[var(--pms-border)] bg-[var(--pms-card2)]" onMouseDown={(e) => { if (e.target === e.currentTarget) setSelection(EMPTY_SELECTION); }}>
        <div className="w-max min-w-full">
          {/* header */}
          <div className="grid items-center border-b border-[var(--pms-border-strong)] bg-[var(--pms-card)]" style={{ gridTemplateColumns: colTpl }}>
            {visibleColumns.map((c) => {
              const sticky = stickyStyle(c, "var(--pms-card)");
              if (c.def.id === "sel") {
                return (
                  <div key="sel" className="flex items-center pl-3.5" style={sticky}>
                    <span onMouseDown={(e) => { e.preventDefault(); setSelection((s) => applySelectAllVisible(s, visibleIds)); }} className="flex h-[17px] w-[17px] cursor-pointer items-center justify-center rounded-[5px] border-[1.5px] text-[11px] text-white" style={{ borderColor: allSel || someSel ? "var(--pms-accent)" : "var(--pms-border-strong)", background: allSel ? "var(--pms-accent)" : "transparent" }}>{allSel ? "✓" : someSel ? "–" : ""}</span>
                  </div>
                );
              }
              const sortable = c.def.sortable;
              return (
                <div
                  key={c.def.id}
                  onClick={sortable ? () => setSortKey(c.def.id) : undefined}
                  className="flex select-none items-center gap-1.5 px-3 py-2.5 text-[10.5px] font-bold uppercase tracking-[0.5px] text-[var(--pms-text-dim)]"
                  style={{ ...sticky, cursor: sortable ? "pointer" : undefined, justifyContent: c.def.align === "center" ? "center" : c.def.align === "end" ? "flex-end" : undefined }}
                >
                  {c.def.label}
                  {sortable ? <span className="text-[10px]" style={{ color: sort.field === c.def.id ? "var(--pms-accent)" : "var(--pms-text-faint)" }}>{arrow(c.def.id)}</span> : null}
                </div>
              );
            })}
          </div>
          {/* per-column quick filter row */}
          <div className="grid border-b border-[var(--pms-border)] bg-[var(--pms-card2)]" style={{ gridTemplateColumns: colTpl }}>
            {visibleColumns.map((c) => {
              if (c.def.id === "durum")
                return (
                  <div key={c.def.id} className="p-2" style={stickyStyle(c, "var(--pms-card2)")}>
                    <select value={fStatus} onChange={(e) => setFStatus(e.target.value)} className="h-8 w-full rounded-lg border border-[var(--pms-border-strong)] bg-[var(--pms-card)] px-2 text-xs outline-none">
                      {[
                        ["all", ui.allStatuses],
                        ["inquiry", ui.statuses.inquiry],
                        ["confirmed", ui.statuses.confirmed],
                        ["checked_in", ui.statuses.checked_in],
                        ["checked_out", ui.statuses.checked_out],
                        ["cancelled", ui.statuses.cancelled],
                        ["no_show", ui.statuses.no_show],
                      ].map(([val, lab]) => <option key={val} value={val}>{lab}</option>)}
                    </select>
                  </div>
                );
              if (c.def.id === "oda")
                return <div key={c.def.id} className="p-2" style={stickyStyle(c, "var(--pms-card2)")}><input value={fRoom} onChange={(e) => setFRoom(e.target.value)} placeholder={ui.roomPlaceholder} className="h-8 w-full rounded-lg border border-[var(--pms-border-strong)] bg-[var(--pms-card)] px-2 text-xs outline-none" /></div>;
              if (c.def.id === "misafir")
                return <div key={c.def.id} className="p-2" style={stickyStyle(c, "var(--pms-card2)")}><input value={fGuest} onChange={(e) => setFGuest(e.target.value)} placeholder={ui.guestPlaceholder} className="h-8 w-full rounded-lg border border-[var(--pms-border-strong)] bg-[var(--pms-card)] px-2 text-xs outline-none" /></div>;
              return <div key={c.def.id} style={stickyStyle(c, "var(--pms-card2)")} />;
            })}
          </div>
          {/* groups + rows */}
          {groups.map((g) => (
            <div key={g.key}>
              {g.showHeader ? (
                <div onMouseDown={(e) => { e.preventDefault(); setCollapsed((c) => ({ ...c, [g.key]: !c[g.key] })); }} className="flex cursor-pointer items-center gap-2.5 border-b border-[var(--pms-border)] bg-[var(--pms-card)] px-4 py-2.5">
                  <span className="w-3 text-[11px] text-[var(--pms-text-dim)]">{collapsed[g.key] ? "▶" : "▼"}</span>
                  <span className="h-2 w-2 rounded-[3px]" style={{ background: v(g.tok) }} />
                  <span className="text-[12.5px] font-semibold">{g.label}</span>
                  <span className="rounded-[10px] bg-[var(--pms-card2)] px-2 py-px text-[11px] tabular-nums text-[var(--pms-text-dim)]">{g.items.length}</span>
                </div>
              ) : null}
              {!g.showHeader || !collapsed[g.key] ? (
                <div className="grid" style={{ gridTemplateColumns: colTpl }}>
                  {g.items.map((r) => {
                    const faded = r.status === "cancelled" || r.status === "checked_out" || r.status === "no_show";
                    const sel = selection.selected.includes(r.id);
                    const isCursor = r.id === cursorId;
                    const rowBg = sel ? "var(--pms-accent-soft)" : faded ? "var(--pms-card2)" : "var(--pms-card2)";
                    return (
                      <div
                        key={r.id}
                        data-row-id={r.id}
                        onClick={(e) => {
                          // Single click SELECTS (Ctrl toggles, Shift ranges) — double click opens.
                          setSelection((s) => applyRowClick(s, r.id, orderedIds, { ctrl: e.ctrlKey || e.metaKey, shift: e.shiftKey }));
                          setCursor(orderedIds.indexOf(r.id));
                        }}
                        onDoubleClick={() => open(r.id)}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          const { state, targetIds } = applyRightClick(selection, r.id);
                          setSelection(state);
                          setCtxMenu({ x: Math.min(e.clientX, window.innerWidth - 280), y: Math.min(e.clientY, window.innerHeight - 380), targetIds });
                        }}
                        className="grid cursor-pointer select-none items-center border-b border-[var(--pms-border)] hover:bg-[var(--pms-card)]"
                        style={{ gridTemplateColumns: "subgrid", gridColumn: "1 / -1", background: sel ? "var(--pms-accent-soft)" : faded ? "var(--pms-bg)" : "var(--pms-card2)", boxShadow: isCursor ? "inset 3px 0 0 var(--pms-accent)" : "none" }}
                      >
                        {visibleColumns.map((c) => renderCell(c.def.id, r, sel, c, sel ? "var(--pms-accent-soft)" : rowBg))}
                      </div>
                    );
                  })}
                </div>
              ) : null}
            </div>
          ))}
          {list.length === 0 ? (
            <div className="p-14 text-center text-sm text-[var(--pms-text-dim)]">
              {ui.noReservations}
              <div className="mt-2.5"><button type="button" onClick={() => { setSearch(""); setFStatus("all"); setFRoom(""); setFGuest(""); patchConfig({ filters: null }); setActiveQuickView("all"); }} className="rounded-[9px] border border-[var(--pms-border-strong)] bg-[var(--pms-card2)] px-4 py-2 text-[12.5px] font-semibold">{ui.clearFilters}</button></div>
            </div>
          ) : null}
        </div>
      </div>

      {/* context menu (shared command registry) */}
      {ctxMenu ? (
        <div className="fixed inset-0 z-[80]" onMouseDown={() => setCtxMenu(null)} onContextMenu={(e) => { e.preventDefault(); setCtxMenu(null); }}>
          <div
            className="absolute max-h-[70vh] min-w-64 overflow-y-auto rounded-[11px] border border-[var(--pms-border-strong)] bg-[var(--pms-panel)] p-1.5 shadow-[var(--pms-shadow)]"
            style={{ left: Math.max(8, ctxMenu.x), top: Math.max(8, ctxMenu.y) }}
            onMouseDown={(e) => e.stopPropagation()}
          >
            <div className="mb-1 border-b border-[var(--pms-border)] px-2.5 pb-2 pt-1.5 text-[11px] text-[var(--pms-text-dim)]">
              {ctxMenu.targetIds.length === 1
                ? (() => { const r = rowById.get(ctxMenu.targetIds[0]); return r ? `${ui.room} ${r.roomNumber ?? "—"} · ${r.guest}` : ui.reservation; })()
                : ui.selectedReservations(ctxMenu.targetIds.length)}
            </div>
            <ReservationCommandList
              ctx={buildCtx(ctxMenu.targetIds)}
              runtime={runtime}
              onAction={() => setCtxMenu(null)}
              onResult={onCommandResult}
            />
          </div>
        </div>
      ) : null}

      {/* opening skeleton */}
      {opening ? (
        <div className="fixed inset-0 z-40">
          <div className="absolute inset-0 bg-slate-900/50 backdrop-blur-sm" />
          <div className="absolute inset-0 flex items-stretch justify-center overflow-hidden sm:items-start sm:p-4">
            <div className="relative z-10 flex min-h-full w-full flex-col bg-white shadow-2xl sm:my-2 sm:min-h-[24rem] sm:max-w-[min(96vw,96rem)] sm:rounded-2xl">
              <div className="flex items-center justify-between border-b px-5 py-4">
                <div className="space-y-2">
                  <div className="h-5 w-48 animate-pulse rounded bg-slate-200" />
                  <div className="h-3 w-72 animate-pulse rounded bg-slate-100" />
                </div>
                <span className="inline-block h-5 w-5 animate-spin rounded-full border-2 border-slate-300 border-t-blue-600" />
              </div>
              <div className="space-y-3 p-5">
                <div className="h-10 w-full max-w-xl animate-pulse rounded-xl bg-slate-100" />
                <div className="grid gap-3 lg:grid-cols-[20rem_1fr]">
                  <div className="hidden h-64 animate-pulse rounded-2xl bg-slate-100 lg:block" />
                  <div className="h-64 animate-pulse rounded-2xl bg-slate-100" />
                </div>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {/* toast */}
      {toast ? (
        <div className="fixed bottom-[24px] left-1/2 z-[90] flex -translate-x-1/2 items-center gap-2.5 rounded-[11px] border border-[var(--pms-border-strong)] bg-[var(--pms-panel)] px-4 py-2.5 shadow-[var(--pms-shadow)]">
          <span className="h-2 w-2 rounded-full" style={{ background: v(toast.tok) }} />
          <span className="text-[13px] font-medium">{toast.msg}</span>
        </div>
      ) : null}
    </div>
  );
}

function flattenConditions(group: ReservationFilterGroup): ReservationFilterCondition[] {
  const out: ReservationFilterCondition[] = [];
  for (const node of group.conditions) {
    if (isFilterGroup(node)) out.push(...flattenConditions(node));
    else out.push(node);
  }
  return out;
}
function pruneEmpty(group: ReservationFilterGroup): ReservationFilterGroup | null {
  const conditions = group.conditions
    .map((node) => (isFilterGroup(node) ? pruneEmpty(node) : node))
    .filter((node): node is ReservationFilterCondition | ReservationFilterGroup => node !== null);
  if (!conditions.length) return null;
  return { ...group, conditions };
}

// ── advanced filter builder ──────────────────────────────────────────────────
function FilterBuilder({
  group,
  onChange,
  onClose,
}: {
  group: ReservationFilterGroup;
  onChange: (group: ReservationFilterGroup) => void;
  onClose: () => void;
}) {
  const ui = reservationsCenterStrings[useAppLanguage()];
  return (
    <div className="rounded-[14px] border border-[var(--pms-border-strong)] bg-[var(--pms-card)] p-3">
      <div className="mb-2 flex items-center justify-between">
        <div className="text-[12.5px] font-bold">{ui.advancedFilters}</div>
        <div className="flex gap-1.5">
          <button type="button" onClick={() => onChange(emptyFilterGroup())} className="rounded-[8px] border border-[var(--pms-border-strong)] bg-[var(--pms-card2)] px-2.5 py-1 text-[11.5px] font-semibold">{ui.clear}</button>
          <button type="button" onClick={onClose} className="rounded-[8px] border border-[var(--pms-border-strong)] bg-[var(--pms-card2)] px-2.5 py-1 text-[11.5px] font-semibold">{ui.close}</button>
        </div>
      </div>
      <GroupEditor group={group} root onChange={onChange} onRemove={() => onChange(emptyFilterGroup())} depth={1} />
    </div>
  );
}

function GroupEditor({
  group,
  root = false,
  depth,
  onChange,
  onRemove,
}: {
  group: ReservationFilterGroup;
  root?: boolean;
  depth: number;
  onChange: (group: ReservationFilterGroup) => void;
  onRemove: () => void;
}) {
  const ui = reservationsCenterStrings[useAppLanguage()];
  const patchNode = (id: string, patch: Partial<ReservationFilterCondition>) =>
    onChange(mapGroup(group, (node) => (node.id === id ? { ...node, ...patch } : node)));
  return (
    <div className={root ? "" : "rounded-[10px] border border-dashed border-[var(--pms-border-strong)] p-2"}>
      <div className="mb-1.5 flex items-center gap-1.5">
        {(["and", "or"] as const).map((c) => (
          <button
            key={c}
            type="button"
            onClick={() => onChange(setCombinator(group, group.id, c))}
            className="rounded-[7px] px-2.5 py-1 text-[11px] font-bold"
            style={{ background: group.combinator === c ? "var(--pms-accent-fill)" : "var(--pms-card2)", color: group.combinator === c ? "#fff" : "var(--pms-text-dim)" }}
          >{c === "and" ? ui.and : ui.or}</button>
        ))}
        <button
          type="button"
          onClick={() => onChange(addToGroup(group, group.id, { id: nextFilterId("c"), field: "status", operator: "eq", value: "confirmed" }))}
          className="rounded-[7px] border border-[var(--pms-border-strong)] bg-[var(--pms-card2)] px-2.5 py-1 text-[11px] font-semibold"
        >＋ {ui.addCondition}</button>
        {depth < 2 ? (
          <button
            type="button"
            onClick={() => onChange(addToGroup(group, group.id, { id: nextFilterId("g"), combinator: "or", conditions: [] }))}
            className="rounded-[7px] border border-[var(--pms-border-strong)] bg-[var(--pms-card2)] px-2.5 py-1 text-[11px] font-semibold"
          >＋ {ui.addGroup}</button>
        ) : null}
        {!root ? (
          <button type="button" onClick={onRemove} className="ml-auto rounded-[7px] px-2 py-1 text-[11px] text-[var(--pms-red)]">{ui.deleteGroup}</button>
        ) : null}
      </div>
      <div className="grid gap-1.5">
        {group.conditions.map((node) =>
          isFilterGroup(node) ? (
            <GroupEditor
              key={node.id}
              group={node}
              depth={depth + 1}
              onChange={(child) => onChange({ ...group, conditions: group.conditions.map((n) => (n.id === node.id ? child : n)) })}
              onRemove={() => onChange(removeGroupNode(group, node.id))}
            />
          ) : (
            <ConditionEditor
              key={node.id}
              condition={node}
              onPatch={(patch) => patchNode(node.id, patch)}
              onRemove={() => onChange(removeGroupNode(group, node.id))}
            />
          ),
        )}
        {!group.conditions.length ? (
          <div className="px-2 py-1 text-[11.5px] text-[var(--pms-text-faint)]">{ui.noConditions}</div>
        ) : null}
      </div>
    </div>
  );
}

const INPUT = "h-8 rounded-lg border border-[var(--pms-border-strong)] bg-[var(--pms-card2)] px-2 text-xs outline-none";

function ConditionEditor({
  condition,
  onPatch,
  onRemove,
}: {
  condition: ReservationFilterCondition;
  onPatch: (patch: Partial<ReservationFilterCondition>) => void;
  onRemove: () => void;
}) {
  const language = useAppLanguage();
  const ui = reservationsCenterStrings[language];
  const field = RESERVATION_FILTER_FIELDS.find((f) => f.id === condition.field) ?? RESERVATION_FILTER_FIELDS[0];
  const operators = operatorsForField(field.id);
  const money = field.type === "money";
  const numberValue = (value: unknown) => (money ? String(Number(value ?? 0) / 100) : String(value ?? ""));
  const parseNumber = (raw: string) => (money ? Math.round(Number(raw || 0) * 100) : Number(raw || 0));
  return (
    <div className="flex flex-wrap items-center gap-1.5" style={{ opacity: condition.disabled ? 0.5 : 1 }}>
      <button
        type="button"
        title={condition.disabled ? ui.enableCondition : ui.disableCondition}
        onClick={() => onPatch({ disabled: !condition.disabled })}
        className="flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--pms-border-strong)] bg-[var(--pms-card2)] text-[11px]"
      >{condition.disabled ? "○" : "●"}</button>
      <select
        value={condition.field}
        onChange={(e) => {
          const nextField = RESERVATION_FILTER_FIELDS.find((f) => f.id === e.target.value)!;
          onPatch({ field: nextField.id, operator: operatorsForField(nextField.id)[0], value: undefined, valueTo: undefined });
        }}
        className={INPUT}
      >
        {RESERVATION_FILTER_FIELDS.map((f) => <option key={f.id} value={f.id}>{ui.fields[f.id] ?? f.label}</option>)}
      </select>
      <select
        value={condition.operator}
        onChange={(e) => onPatch({ operator: e.target.value as ReservationFilterCondition["operator"], value: undefined, valueTo: undefined })}
        className={INPUT}
      >
        {operators.map((op) => <option key={op} value={op}>{reservationCenterOperatorLabel(language, op)}</option>)}
      </select>
      {!VALUELESS_OPERATORS.has(condition.operator) ? (
        condition.operator === "last_n_days" ? (
          <input type="number" min={1} value={String(condition.value ?? "")} onChange={(e) => onPatch({ value: Number(e.target.value) })} placeholder={ui.daysPlaceholder} className={`${INPUT} w-20`} />
        ) : LIST_OPERATORS.has(condition.operator) && field.options ? (
          <div className="flex flex-wrap gap-1">
            {field.options.map(([value]) => {
              const list = Array.isArray(condition.value) ? condition.value.map(String) : [];
              const on = list.includes(value);
              return (
                <button
                  key={value}
                  type="button"
                  onClick={() => onPatch({ value: on ? list.filter((x) => x !== value) : [...list, value] })}
                  className="rounded-[7px] border px-2 py-1 text-[11px] font-semibold"
                  style={{ background: on ? "var(--pms-accent-soft)" : "var(--pms-card2)", color: on ? "var(--pms-accent)" : "var(--pms-text-dim)", borderColor: on ? "var(--pms-accent)" : "var(--pms-border)" }}
                >{reservationCenterEnumLabel(language, field.id, value)}</button>
              );
            })}
          </div>
        ) : LIST_OPERATORS.has(condition.operator) ? (
          <input
            value={Array.isArray(condition.value) ? condition.value.join(", ") : ""}
            onChange={(e) => onPatch({ value: e.target.value.split(",").map((s) => s.trim()).filter(Boolean) })}
            placeholder={ui.valuesPlaceholder}
            className={`${INPUT} w-48`}
          />
        ) : field.type === "date" ? (
          <>
            <input type="date" value={String(condition.value ?? "")} onChange={(e) => onPatch({ value: e.target.value })} className={INPUT} />
            {RANGE_OPERATORS.has(condition.operator) ? (
              <input type="date" value={String(condition.valueTo ?? "")} onChange={(e) => onPatch({ valueTo: e.target.value })} className={INPUT} />
            ) : null}
          </>
        ) : field.type === "number" || field.type === "money" ? (
          <>
            <input type="number" value={numberValue(condition.value)} onChange={(e) => onPatch({ value: parseNumber(e.target.value) })} className={`${INPUT} w-24`} />
            {RANGE_OPERATORS.has(condition.operator) ? (
              <input type="number" value={numberValue(condition.valueTo)} onChange={(e) => onPatch({ valueTo: parseNumber(e.target.value) })} className={`${INPUT} w-24`} />
            ) : null}
            {money ? <span className="text-[11px] text-[var(--pms-text-faint)]">{ui.amount}</span> : null}
          </>
        ) : field.options && (condition.operator === "eq" || condition.operator === "neq") ? (
          <select value={String(condition.value ?? "")} onChange={(e) => onPatch({ value: e.target.value })} className={INPUT}>
            <option value="">—</option>
            {field.options.map(([value]) => <option key={value} value={value}>{reservationCenterEnumLabel(language, field.id, value)}</option>)}
          </select>
        ) : (
          <input value={String(condition.value ?? "")} onChange={(e) => onPatch({ value: e.target.value })} className={`${INPUT} w-40`} />
        )
      ) : null}
      <button type="button" onClick={onRemove} title={ui.removeCondition} className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--pms-red)]">✕</button>
    </div>
  );
}

// ── column configuration panel ───────────────────────────────────────────────
function ColumnPanel({
  config,
  onChange,
  onClose,
}: {
  config: ReservationViewProfileConfig;
  onChange: (config: ReservationViewProfileConfig) => void;
  onClose: () => void;
}) {
  const language = useAppLanguage();
  const ui = reservationsCenterStrings[language];
  const dragId = useRef<string | null>(null);
  const orderedCols = [...config.columns].sort((a, b) => a.order - b.order);

  function patchColumn(id: string, patch: Partial<(typeof config.columns)[number]>) {
    onChange({
      ...config,
      columns: config.columns.map((c) => (c.id === id ? { ...c, ...patch } : c)),
    });
  }
  function moveColumn(fromId: string, toId: string) {
    if (fromId === toId) return;
    const ids = orderedCols.map((c) => c.id);
    const from = ids.indexOf(fromId);
    const to = ids.indexOf(toId);
    if (from < 0 || to < 0) return;
    ids.splice(to, 0, ...ids.splice(from, 1));
    onChange({
      ...config,
      columns: config.columns.map((c) => ({ ...c, order: ids.indexOf(c.id) })),
    });
  }
  const favorites = config.toolbarFavorites ?? DEFAULT_TOOLBAR_FAVORITES;

  return (
    <div className="rounded-[14px] border border-[var(--pms-border-strong)] bg-[var(--pms-card)] p-3">
      <div className="mb-2 flex items-center justify-between">
        <div className="text-[12.5px] font-bold">{ui.columnsAndView}</div>
        <div className="flex gap-1.5">
          <button
            type="button"
            onClick={() => onChange({ ...defaultViewProfileConfig(), toolbarFavorites: config.toolbarFavorites })}
            className="rounded-[8px] border border-[var(--pms-border-strong)] bg-[var(--pms-card2)] px-2.5 py-1 text-[11.5px] font-semibold"
          >{ui.resetLayout}</button>
          <button type="button" onClick={onClose} className="rounded-[8px] border border-[var(--pms-border-strong)] bg-[var(--pms-card2)] px-2.5 py-1 text-[11.5px] font-semibold">{ui.close}</button>
        </div>
      </div>
      <div className="grid gap-1 sm:grid-cols-2">
        {orderedCols.map((c) => {
          const sourceDef = RESERVATION_COLUMNS.find((d) => d.id === c.id)!;
          const def = { ...sourceDef, label: ui.columnsMap[sourceDef.id] ?? sourceDef.label };
          return (
            <div
              key={c.id}
              draggable
              onDragStart={() => { dragId.current = c.id; }}
              onDragOver={(e) => e.preventDefault()}
              onDrop={() => { if (dragId.current) moveColumn(dragId.current, c.id); dragId.current = null; }}
              className="flex items-center gap-2 rounded-[9px] border border-[var(--pms-border)] bg-[var(--pms-card2)] px-2 py-1.5"
            >
              <span className="cursor-grab text-[var(--pms-text-faint)]" title={ui.dragToReorder}>⠿</span>
              <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-[12px] font-semibold">
                <input
                  type="checkbox"
                  checked={c.visible}
                  disabled={def.required}
                  onChange={(e) => patchColumn(c.id, { visible: e.target.checked })}
                />
                <span className="truncate">{def.label}{def.required ? " *" : ""}</span>
              </label>
              <input
                type="number"
                min={40}
                max={800}
                value={c.width ?? def.width}
                onChange={(e) => patchColumn(c.id, { width: Math.min(800, Math.max(40, Number(e.target.value) || def.width)) })}
                title={ui.widthPx}
                className="h-7 w-16 rounded-md border border-[var(--pms-border-strong)] bg-[var(--pms-card)] px-1.5 text-[11px] outline-none"
              />
              <select
                value={c.pin ?? ""}
                onChange={(e) => patchColumn(c.id, { pin: (e.target.value || null) as "left" | "right" | null })}
                title={ui.pin}
                className="h-7 rounded-md border border-[var(--pms-border-strong)] bg-[var(--pms-card)] px-1 text-[11px] outline-none"
              >
                <option value="">—</option>
                <option value="left">{ui.pinLeft}</option>
                <option value="right">{ui.pinRight}</option>
              </select>
              <button
                type="button"
                title={ui.resetColumn}
                onClick={() => patchColumn(c.id, { width: def.width, pin: null, visible: def.required || true })}
                className="h-7 w-7 rounded-md border border-[var(--pms-border)] text-[11px] text-[var(--pms-text-dim)]"
              >↺</button>
            </div>
          );
        })}
      </div>
      <div className="mt-3 border-t border-[var(--pms-border)] pt-2">
        <div className="mb-1.5 text-[11.5px] font-bold text-[var(--pms-text-dim)]">{ui.toolbarFavorites}</div>
        <div className="flex flex-wrap gap-1.5">
          {TOOLBAR_PINNABLE_COMMAND_IDS.map((id) => {
            const command = getReservationCommand(id);
            if (!command) return null;
            const on = favorites.includes(id);
            return (
              <button
                key={id}
                type="button"
                onClick={() => {
                  const next = on ? favorites.filter((f) => f !== id) : [...favorites, id].slice(0, 7);
                  onChange({ ...config, toolbarFavorites: next });
                }}
                className="rounded-[8px] border px-2.5 py-1 text-[11.5px] font-semibold"
                style={{ background: on ? "var(--pms-accent-soft)" : "var(--pms-card2)", color: on ? "var(--pms-accent)" : "var(--pms-text-dim)", borderColor: on ? "var(--pms-accent)" : "var(--pms-border)" }}
              >{command.glyph} {(() => {
                const text = reservationCommandText(language, command.id, {
                  label: command.label,
                  shortLabel: command.shortLabel,
                });
                return text.shortLabel ?? text.label;
              })()}</button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

// ── profile menu ─────────────────────────────────────────────────────────────
function ProfileMenu({
  sysProfiles,
  storedProfiles,
  activeProfileId,
  dirty,
  canHotelScope,
  onApply,
  onSave,
  onSaveAs,
  onRename,
  onDuplicate,
  onSetDefault,
  onDelete,
  onRevert,
  onReset,
  onClose,
}: {
  sysProfiles: ReturnType<typeof systemProfiles>;
  storedProfiles: StoredViewProfile[];
  activeProfileId: string;
  dirty: boolean;
  canHotelScope: boolean;
  onApply: (id: string, config: ReservationViewProfileConfig) => void;
  onSave: () => void;
  onSaveAs: (scope: "personal" | "hotel") => void;
  onRename: (profile: StoredViewProfile) => void;
  onDuplicate: (profile: StoredViewProfile) => void;
  onSetDefault: (profile: StoredViewProfile, isDefault: boolean) => void;
  onDelete: (profile: StoredViewProfile) => void;
  onRevert: () => void;
  onReset: () => void;
  onClose: () => void;
}) {
  const ui = reservationsCenterStrings[useAppLanguage()];
  const personal = storedProfiles.filter((p) => p.scope === "personal");
  const hotel = storedProfiles.filter((p) => p.scope === "hotel");
  return (
    <div className="absolute left-0 top-10 z-40 w-80 rounded-[11px] border border-[var(--pms-border-strong)] bg-[var(--pms-panel)] p-1.5 shadow-[var(--pms-shadow)]">
      <div className="px-2.5 py-1 text-[10.5px] font-bold uppercase tracking-wider text-[var(--pms-text-faint)]">{ui.systemViews}</div>
      {sysProfiles.map((p) => (
        <button key={p.id} type="button" onClick={() => onApply(p.id, p.config)} className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-[12.5px] hover:bg-[var(--pms-card)]">
          <span className="w-3 text-[11px]">{activeProfileId === p.id ? "●" : ""}</span>{p.name}
        </button>
      ))}
      {personal.length ? (
        <>
          <div className="mt-1 px-2.5 py-1 text-[10.5px] font-bold uppercase tracking-wider text-[var(--pms-text-faint)]">{ui.personalProfiles}</div>
          {personal.map((p) => (
            <div key={p.id} className="flex items-center gap-1 rounded-md px-1 hover:bg-[var(--pms-card)]">
              <button type="button" onClick={() => onApply(p.id, p.config)} className="flex min-w-0 flex-1 items-center gap-2 px-1.5 py-1.5 text-left text-[12.5px]">
                <span className="w-3 text-[11px]">{activeProfileId === p.id ? "●" : ""}</span>
                <span className="truncate">{p.name}</span>
                {p.isDefault ? <span title={ui.default} className="text-[10px] text-[var(--pms-amber)]">★</span> : null}
              </button>
              <button type="button" title={p.isDefault ? ui.removeDefault : ui.makeDefault} onClick={() => onSetDefault(p, !p.isDefault)} className="h-6 w-6 rounded text-[11px] text-[var(--pms-text-dim)]">★</button>
              <button type="button" title={ui.rename} onClick={() => onRename(p)} className="h-6 w-6 rounded text-[11px] text-[var(--pms-text-dim)]">✎</button>
              <button type="button" title={ui.duplicate} onClick={() => onDuplicate(p)} className="h-6 w-6 rounded text-[11px] text-[var(--pms-text-dim)]">⧉</button>
              <button type="button" title={ui.delete} onClick={() => onDelete(p)} className="h-6 w-6 rounded text-[11px] text-[var(--pms-red)]">🗑</button>
            </div>
          ))}
        </>
      ) : null}
      {hotel.length ? (
        <>
          <div className="mt-1 px-2.5 py-1 text-[10.5px] font-bold uppercase tracking-wider text-[var(--pms-text-faint)]">{ui.hotelProfiles}</div>
          {hotel.map((p) => (
            <div key={p.id} className="flex items-center gap-1 rounded-md px-1 hover:bg-[var(--pms-card)]">
              <button type="button" onClick={() => onApply(p.id, p.config)} className="flex min-w-0 flex-1 items-center gap-2 px-1.5 py-1.5 text-left text-[12.5px]">
                <span className="w-3 text-[11px]">{activeProfileId === p.id ? "●" : ""}</span>
                <span className="truncate">{p.name}</span>
              </button>
              {canHotelScope ? (
                <>
                  <button type="button" title={ui.rename} onClick={() => onRename(p)} className="h-6 w-6 rounded text-[11px] text-[var(--pms-text-dim)]">✎</button>
                  <button type="button" title={ui.delete} onClick={() => onDelete(p)} className="h-6 w-6 rounded text-[11px] text-[var(--pms-red)]">🗑</button>
                </>
              ) : null}
            </div>
          ))}
        </>
      ) : null}
      <hr className="my-1 border-[var(--pms-border)]" />
      <div className="grid gap-0.5 px-1 pb-1">
        <button type="button" disabled={!dirty} onClick={onSave} className="rounded-md px-2 py-1.5 text-left text-[12px] font-semibold hover:bg-[var(--pms-card)] disabled:opacity-40">💾 {ui.save}</button>
        <button type="button" onClick={() => onSaveAs("personal")} className="rounded-md px-2 py-1.5 text-left text-[12px] hover:bg-[var(--pms-card)]">{ui.saveAsPersonal}</button>
        {canHotelScope ? (
          <button type="button" onClick={() => onSaveAs("hotel")} className="rounded-md px-2 py-1.5 text-left text-[12px] hover:bg-[var(--pms-card)]">{ui.saveAsHotel}</button>
        ) : null}
        <button type="button" disabled={!dirty} onClick={onRevert} className="rounded-md px-2 py-1.5 text-left text-[12px] hover:bg-[var(--pms-card)] disabled:opacity-40">↩ {ui.revertChanges}</button>
        <button type="button" onClick={onReset} className="rounded-md px-2 py-1.5 text-left text-[12px] hover:bg-[var(--pms-card)]">{ui.resetSystem}</button>
        <button type="button" onClick={onClose} className="rounded-md px-2 py-1.5 text-left text-[12px] text-[var(--pms-text-dim)] hover:bg-[var(--pms-card)]">{ui.close}</button>
      </div>
    </div>
  );
}
