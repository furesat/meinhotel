// Reservations view-profile model: column catalogue, profile configuration
// shape, server-side validation whitelist and the read-only system profiles.
//
// Pure module — the persistence server action validates EVERY stored
// configuration through validateViewProfileConfig, so a malformed or spoofed
// payload can never reach the table or blank out the grid on load.

import {
  emptyFilterGroup,
  buildQuickView,
  migrateLegacyFilterGroup,
  validateFilterGroup,
  type ReservationFilterGroup,
} from "@/lib/front-office/reservation-filters";
import { TOOLBAR_PINNABLE_COMMAND_IDS } from "@/lib/front-office/reservation-commands";

export const RESERVATION_VIEW_MODULE_KEY = "reservations";
export const VIEW_PROFILE_CONFIG_VERSION = 1;

export type ReservationColumnDef = {
  id: string;
  label: string;
  /** Default width in px (min 40, max 800 when user-resized). */
  width: number;
  /** Required columns cannot be hidden (selection, identity, actions). */
  required?: boolean;
  sortable?: boolean;
  align?: "start" | "center" | "end";
};

/** Every available column maps to data the list query ALREADY loads — no
 *  hidden column triggers an extra relationship fetch. */
export const RESERVATION_COLUMNS: ReservationColumnDef[] = [
  { id: "sel", label: "Seçim", width: 44, required: true },
  { id: "durum", label: "Durum", width: 130, required: true },
  { id: "giris", label: "Giriş", width: 116, sortable: true },
  { id: "cikis", label: "Çıkış", width: 116, sortable: true },
  { id: "oda", label: "Oda", width: 92, sortable: true },
  { id: "misafir", label: "Misafir", width: 220, required: true, sortable: true },
  { id: "gece", label: "Gece", width: 68, sortable: true, align: "center" },
  { id: "yet", label: "Yetişkin", width: 64, align: "center" },
  { id: "cocuk", label: "Çocuk", width: 72, align: "center" },
  { id: "kanal", label: "Kanal", width: 136 },
  { id: "bakiye", label: "Bakiye", width: 118, sortable: true, align: "end" },
  { id: "hk", label: "Housekeeping", width: 110, align: "end" },
  { id: "kat", label: "Kat", width: 60, align: "center" },
  { id: "odatipi", label: "Oda Tipi", width: 110 },
  { id: "eposta", label: "E-posta", width: 180 },
  { id: "telefon", label: "Telefon", width: 130 },
  { id: "uyruk", label: "Uyruk", width: 90 },
  { id: "olusturma", label: "Oluşturma", width: 110, sortable: true },
  { id: "kilit", label: "Folyo Kilidi", width: 90, align: "center" },
  { id: "islem", label: "İşlem", width: 118, required: true, align: "end" },
];

const COLUMN_IDS = new Set(RESERVATION_COLUMNS.map((c) => c.id));
const SORTABLE_IDS = new Set(RESERVATION_COLUMNS.filter((c) => c.sortable).map((c) => c.id));
/** At least one of these identity columns must stay visible. */
const IDENTITY_COLUMN_IDS = ["misafir", "oda", "durum"];

export type ReservationViewColumnState = {
  id: string;
  visible: boolean;
  order: number;
  width?: number;
  pin?: "left" | "right" | null;
};

export type ReservationViewSort = { field: string; direction: "asc" | "desc" };

export type ReservationViewProfileConfig = {
  version: number;
  columns: ReservationViewColumnState[];
  sort: ReservationViewSort[];
  filters: ReservationFilterGroup | null;
  groupBy?: string | null;
  density: "compact" | "standard" | "comfortable";
  pageSize?: number;
  toolbarFavorites?: string[];
};

const GROUP_BY_VALUES = new Set(["none", "status", "floor", "channel", "date"]);
const DENSITIES = new Set(["compact", "standard", "comfortable"]);
const PINNABLE = new Set<string>(TOOLBAR_PINNABLE_COMMAND_IDS);

/** Default layout: current column set/order with defaults applied. */
export function defaultViewProfileConfig(): ReservationViewProfileConfig {
  return {
    version: VIEW_PROFILE_CONFIG_VERSION,
    columns: RESERVATION_COLUMNS.map((column, index) => ({
      id: column.id,
      visible:
        column.required ||
        ["giris", "cikis", "oda", "gece", "yet", "cocuk", "kanal", "bakiye", "hk"].includes(column.id),
      order: index,
      width: column.width,
      pin: null,
    })),
    sort: [{ field: "giris", direction: "desc" }],
    filters: null,
    groupBy: "none",
    density: "comfortable",
    toolbarFavorites: undefined,
  };
}

export type ProfileConfigValidation =
  | { ok: true; config: ReservationViewProfileConfig; warnings?: string[] }
  | { ok: false; error: string };

/**
 * Validate + normalize an untrusted profile configuration. Unknown column ids
 * (e.g. removed in a later release) are DROPPED, missing known columns are
 * appended hidden — a stored profile can age safely. Rejects payloads that
 * would produce an unusable grid or exceed sane bounds.
 */
export function validateViewProfileConfig(raw: unknown): ProfileConfigValidation {
  if (!raw || typeof raw !== "object" || Array.isArray(raw))
    return { ok: false, error: "Profil yapılandırması geçersiz." };
  const input = raw as Record<string, unknown>;
  if (input.version !== VIEW_PROFILE_CONFIG_VERSION)
    return { ok: false, error: "Profil sürümü desteklenmiyor." };
  if (!Array.isArray(input.columns)) return { ok: false, error: "Sütun listesi geçersiz." };

  const seen = new Set<string>();
  const columns: ReservationViewColumnState[] = [];
  for (const entry of input.columns as unknown[]) {
    if (!entry || typeof entry !== "object") continue;
    const col = entry as Record<string, unknown>;
    const id = String(col.id ?? "");
    if (!COLUMN_IDS.has(id) || seen.has(id)) continue; // unknown/renamed ids migrate away
    seen.add(id);
    const width = Number(col.width);
    const pin = col.pin === "left" || col.pin === "right" ? col.pin : null;
    columns.push({
      id,
      visible: col.visible !== false,
      order: Number.isFinite(Number(col.order)) ? Number(col.order) : columns.length,
      width: Number.isFinite(width) ? Math.min(800, Math.max(40, Math.round(width))) : undefined,
      pin,
    });
  }
  // Append any catalogue column the stored profile does not know about.
  for (const def of RESERVATION_COLUMNS) {
    if (!seen.has(def.id)) {
      columns.push({ id: def.id, visible: Boolean(def.required), order: columns.length, width: def.width, pin: null });
    }
  }
  // Required columns can never be hidden; the grid can never go blank.
  for (const column of columns) {
    const def = RESERVATION_COLUMNS.find((d) => d.id === column.id);
    if (def?.required) column.visible = true;
  }
  if (!columns.some((c) => c.visible && IDENTITY_COLUMN_IDS.includes(c.id)))
    return { ok: false, error: "En az bir kimlik sütunu (misafir/oda/durum) görünür olmalı." };

  const sort: ReservationViewSort[] = [];
  if (Array.isArray(input.sort)) {
    for (const entry of input.sort as unknown[]) {
      if (!entry || typeof entry !== "object") continue;
      const s = entry as Record<string, unknown>;
      const field = String(s.field ?? "");
      if (!SORTABLE_IDS.has(field)) continue;
      sort.push({ field, direction: s.direction === "asc" ? "asc" : "desc" });
      if (sort.length >= 3) break;
    }
  }
  if (!sort.length) sort.push({ field: "giris", direction: "desc" });

  // Filters age across whitelist changes: migrate what is unambiguous
  // (legacy `stay` scalars → interval form) and DROP what remains invalid
  // instead of rejecting the profile — a saved layout must never disappear
  // or silently blank the grid because one stored condition went stale.
  let filters: ReservationFilterGroup | null = null;
  const warnings: string[] = [];
  if (input.filters != null && typeof input.filters === "object") {
    const migrated = migrateLegacyFilterGroup(input.filters as ReservationFilterGroup);
    if (validateFilterGroup(migrated).length === 0) {
      filters = migrated;
    } else {
      warnings.push("Profildeki eski veya geçersiz filtre koşulları güvenli şekilde çıkarıldı.");
    }
  }

  const groupBy =
    typeof input.groupBy === "string" && GROUP_BY_VALUES.has(input.groupBy) ? input.groupBy : "none";
  const density =
    typeof input.density === "string" && DENSITIES.has(input.density)
      ? (input.density as ReservationViewProfileConfig["density"])
      : "comfortable";
  const pageSizeNum = Number(input.pageSize);
  const pageSize =
    Number.isInteger(pageSizeNum) && pageSizeNum >= 25 && pageSizeNum <= 500 ? pageSizeNum : undefined;

  let toolbarFavorites: string[] | undefined;
  if (Array.isArray(input.toolbarFavorites)) {
    toolbarFavorites = (input.toolbarFavorites as unknown[])
      .map(String)
      .filter((id) => PINNABLE.has(id))
      .slice(0, 7);
  }

  return {
    ok: true,
    warnings: warnings.length ? warnings : undefined,
    config: {
      version: VIEW_PROFILE_CONFIG_VERSION,
      columns: columns.sort((a, b) => a.order - b.order).map((c, i) => ({ ...c, order: i })),
      sort,
      filters,
      groupBy,
      density,
      pageSize,
      toolbarFavorites,
    },
  };
}

export type ReservationViewProfile = {
  id: string;
  name: string;
  scope: "system" | "personal" | "hotel";
  isDefault?: boolean;
  config: ReservationViewProfileConfig;
};

function systemConfig(
  visible: string[],
  quickViewId: string | null,
  today: string,
  overrides: Partial<ReservationViewProfileConfig> = {},
): ReservationViewProfileConfig {
  const base = defaultViewProfileConfig();
  for (const column of base.columns) {
    const def = RESERVATION_COLUMNS.find((d) => d.id === column.id);
    column.visible = Boolean(def?.required) || visible.includes(column.id);
  }
  return {
    ...base,
    filters: quickViewId ? buildQuickView(quickViewId, today) ?? emptyFilterGroup() : null,
    ...overrides,
  };
}

/** Read-only defaults available to every user. Materialized per "today". */
export function systemProfiles(today: string): ReservationViewProfile[] {
  const std = ["giris", "cikis", "oda", "gece", "yet", "cocuk", "kanal", "bakiye", "hk"];
  return [
    { id: "sys-front-desk", name: "Ön Büro", scope: "system", config: systemConfig(std, null, today) },
    { id: "sys-arrivals", name: "Bugün Giriş", scope: "system", config: systemConfig(std, "arrivals-today", today, { sort: [{ field: "oda", direction: "asc" }] }) },
    { id: "sys-departures", name: "Bugün Çıkış", scope: "system", config: systemConfig([...std, "kilit"], "departures-today", today, { sort: [{ field: "oda", direction: "asc" }] }) },
    { id: "sys-in-house", name: "Konaklayan", scope: "system", config: systemConfig(std, "in-house", today) },
    { id: "sys-accounting", name: "Muhasebe", scope: "system", config: systemConfig(["giris", "cikis", "oda", "gece", "kanal", "bakiye", "kilit", "olusturma"], null, today, { sort: [{ field: "bakiye", direction: "desc" }] }) },
    { id: "sys-unassigned", name: "Odasız", scope: "system", config: systemConfig(std, "unassigned", today) },
    { id: "sys-open-balances", name: "Açık Bakiye", scope: "system", config: systemConfig([...std, "eposta", "telefon"], "open-balances", today, { sort: [{ field: "bakiye", direction: "desc" }] }) },
    { id: "sys-cancelled", name: "İptal / No-Show", scope: "system", config: systemConfig([...std, "olusturma"], "cancelled", today) },
  ];
}

/** Reserved name for the debounced autosaved "current" personal layout. */
export const CURRENT_LAYOUT_NAME = "__current__";

export function isReservedProfileName(name: string): boolean {
  return name.trim() === CURRENT_LAYOUT_NAME || name.trim().startsWith("sys-");
}
