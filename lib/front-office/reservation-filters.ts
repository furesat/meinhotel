// Typed advanced-filter engine for the Reservations Center.
//
// The browser NEVER sends raw SQL or Supabase filter syntax: filters travel as
// this AST, both the client preview and the server validate it against the
// field/operator whitelists below, and evaluation is a pure function shared by
// both sides. Quick views are expressed through the SAME model.

export type ReservationFilterFieldType =
  | "text"
  | "number"
  | "money"
  | "date"
  | "enum"
  | "boolean";

export type ReservationFilterOperator =
  | "eq"
  | "neq"
  | "contains"
  | "not_contains"
  | "starts_with"
  | "ends_with"
  | "gt"
  | "gte"
  | "lt"
  | "lte"
  | "between"
  | "not_between"
  | "in"
  | "not_in"
  | "is_empty"
  | "not_empty"
  | "on"
  | "not_on"
  | "before"
  | "on_or_before"
  | "after"
  | "on_or_after"
  | "today"
  | "yesterday"
  | "tomorrow"
  | "this_week"
  | "next_7_days"
  | "this_month"
  | "last_n_days"
  | "overlaps"
  | "is_true"
  | "is_false";

export type ReservationFilterCondition = {
  id: string;
  field: string;
  operator: ReservationFilterOperator;
  value?: unknown;
  valueTo?: unknown;
  disabled?: boolean;
};

export type ReservationFilterGroup = {
  id: string;
  combinator: "and" | "or";
  conditions: Array<ReservationFilterCondition | ReservationFilterGroup>;
};

export function isFilterGroup(
  node: ReservationFilterCondition | ReservationFilterGroup,
): node is ReservationFilterGroup {
  return "combinator" in node;
}

/** The row shape the filter engine evaluates — the Reservations Center row. */
export type FilterableReservationRow = {
  id: string;
  status: string;
  checkIn: string;
  checkOut: string;
  nights: number;
  roomNumber: string | null;
  roomType: string | null;
  floor: number | null;
  hkStatus: string | null;
  guest: string;
  vip: boolean;
  blacklist: boolean;
  hasNote: boolean;
  adults: number;
  children: number;
  balanceCents: number;
  channel: string;
  email: string;
  phone: string;
  createdAt?: string | null;
  nationality?: string | null;
  folioLocked?: boolean;
};

type FieldDef = {
  id: string;
  label: string;
  type: ReservationFilterFieldType;
  /** enum options for enum fields (value → label) */
  options?: [string, string][];
  get: (row: FilterableReservationRow) => unknown;
};

/** Server-owned field whitelist. Anything outside this list is rejected. */
export const RESERVATION_FILTER_FIELDS: FieldDef[] = [
  {
    id: "status",
    label: "Durum",
    type: "enum",
    options: [
      ["inquiry", "Bekleyen"],
      ["confirmed", "Onaylı"],
      ["checked_in", "Konaklayan"],
      ["checked_out", "Çıkış Yapıldı"],
      ["cancelled", "İptal"],
      ["no_show", "No-Show"],
    ],
    get: (r) => r.status,
  },
  { id: "check_in", label: "Giriş tarihi", type: "date", get: (r) => r.checkIn },
  { id: "check_out", label: "Çıkış tarihi", type: "date", get: (r) => r.checkOut },
  { id: "stay", label: "Konaklama aralığı", type: "date", get: (r) => r.checkIn },
  { id: "created_at", label: "Oluşturma tarihi", type: "date", get: (r) => (r.createdAt ?? "").slice(0, 10) || null },
  { id: "nights", label: "Gece", type: "number", get: (r) => r.nights },
  { id: "adults", label: "Yetişkin", type: "number", get: (r) => r.adults },
  { id: "children", label: "Çocuk", type: "number", get: (r) => r.children },
  { id: "balance", label: "Açık bakiye", type: "money", get: (r) => r.balanceCents },
  { id: "guest", label: "Misafir", type: "text", get: (r) => r.guest },
  { id: "email", label: "E-posta", type: "text", get: (r) => r.email },
  { id: "phone", label: "Telefon", type: "text", get: (r) => r.phone },
  { id: "room", label: "Oda no", type: "text", get: (r) => r.roomNumber },
  { id: "room_type", label: "Oda tipi", type: "text", get: (r) => r.roomType },
  { id: "floor", label: "Kat", type: "number", get: (r) => r.floor },
  { id: "channel", label: "Kanal", type: "text", get: (r) => r.channel },
  { id: "nationality", label: "Uyruk", type: "text", get: (r) => r.nationality ?? null },
  {
    id: "hk_status",
    label: "Housekeeping",
    type: "enum",
    options: [
      ["clean", "Temiz"],
      ["dirty", "Kirli"],
      ["inspected", "Kontrol"],
      ["out_of_order", "Arıza"],
    ],
    get: (r) => r.hkStatus,
  },
  { id: "vip", label: "VIP", type: "boolean", get: (r) => r.vip },
  { id: "blacklist", label: "Kara liste", type: "boolean", get: (r) => r.blacklist },
  { id: "has_note", label: "Not / uyarı", type: "boolean", get: (r) => r.hasNote },
  { id: "has_room", label: "Oda atanmış", type: "boolean", get: (r) => Boolean(r.roomNumber) },
  { id: "has_balance", label: "Açık bakiyesi var", type: "boolean", get: (r) => r.balanceCents > 0 },
  { id: "folio_locked", label: "Folyo kilitli", type: "boolean", get: (r) => Boolean(r.folioLocked) },
];

const FIELD_BY_ID = new Map(RESERVATION_FILTER_FIELDS.map((f) => [f.id, f]));

export const OPERATORS_BY_TYPE: Record<ReservationFilterFieldType, ReservationFilterOperator[]> = {
  text: ["eq", "neq", "contains", "not_contains", "starts_with", "ends_with", "is_empty", "not_empty", "in", "not_in"],
  number: ["eq", "neq", "gt", "gte", "lt", "lte", "between", "not_between", "is_empty", "not_empty"],
  money: ["eq", "neq", "gt", "gte", "lt", "lte", "between", "not_between", "is_empty", "not_empty"],
  date: [
    "on", "not_on", "before", "on_or_before", "after", "on_or_after", "between", "not_between",
    "today", "yesterday", "tomorrow", "this_week", "next_7_days", "this_month", "last_n_days", "overlaps",
    "is_empty", "not_empty",
  ],
  enum: ["eq", "neq", "in", "not_in", "is_empty", "not_empty"],
  boolean: ["is_true", "is_false"],
};

export const OPERATOR_LABELS: Record<ReservationFilterOperator, string> = {
  eq: "eşittir", neq: "eşit değildir", contains: "içerir", not_contains: "içermez",
  starts_with: "ile başlar", ends_with: "ile biter", gt: "büyüktür", gte: "büyük veya eşit",
  lt: "küçüktür", lte: "küçük veya eşit", between: "arasında", not_between: "arasında değil",
  in: "şunlardan biri", not_in: "hiçbiri değil", is_empty: "boş", not_empty: "dolu",
  on: "tarihinde", not_on: "tarihinde değil", before: "öncesinde", on_or_before: "tarihinde veya önce",
  after: "sonrasında", on_or_after: "tarihinde veya sonra", today: "bugün", yesterday: "dün",
  tomorrow: "yarın", this_week: "bu hafta", next_7_days: "önümüzdeki 7 gün", this_month: "bu ay",
  last_n_days: "son N gün", overlaps: "aralıkla çakışır", is_true: "evet", is_false: "hayır",
};

/** Operators that need no value input at all. */
export const VALUELESS_OPERATORS = new Set<ReservationFilterOperator>([
  "is_empty", "not_empty", "today", "yesterday", "tomorrow", "this_week",
  "next_7_days", "this_month", "is_true", "is_false",
]);
export const RANGE_OPERATORS = new Set<ReservationFilterOperator>(["between", "not_between", "overlaps"]);
export const LIST_OPERATORS = new Set<ReservationFilterOperator>(["in", "not_in"]);

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_DEPTH = 3;
const MAX_CONDITIONS = 30;

export type FilterValidationError = { path: string; message: string };

/** Server-side (and client) validation: whitelisted fields, operators allowed
 *  for the field's type, bounded depth/size, well-formed values. */
export function validateFilterGroup(
  group: ReservationFilterGroup,
  depth = 1,
  counter = { n: 0 },
): FilterValidationError[] {
  const errors: FilterValidationError[] = [];
  if (depth > MAX_DEPTH) return [{ path: group.id, message: "Filtre grubu çok derin." }];
  if (group.combinator !== "and" && group.combinator !== "or")
    errors.push({ path: group.id, message: "Geçersiz bağlaç." });
  if (!Array.isArray(group.conditions))
    return [...errors, { path: group.id, message: "Koşul listesi geçersiz." }];
  for (const node of group.conditions) {
    if (isFilterGroup(node)) {
      errors.push(...validateFilterGroup(node, depth + 1, counter));
      continue;
    }
    counter.n += 1;
    if (counter.n > MAX_CONDITIONS) {
      errors.push({ path: node.id, message: "Çok fazla koşul." });
      break;
    }
    const field = FIELD_BY_ID.get(node.field);
    if (!field) {
      errors.push({ path: node.id, message: `Bilinmeyen alan: ${node.field}` });
      continue;
    }
    if (!OPERATORS_BY_TYPE[field.type].includes(node.operator)) {
      errors.push({ path: node.id, message: `“${field.label}” için geçersiz operatör: ${node.operator}` });
      continue;
    }
    if (VALUELESS_OPERATORS.has(node.operator)) continue;
    if (node.operator === "last_n_days") {
      const n = Number(node.value);
      if (!Number.isInteger(n) || n < 1 || n > 3650)
        errors.push({ path: node.id, message: "Gün sayısı 1–3650 arasında olmalı." });
      continue;
    }
    if (LIST_OPERATORS.has(node.operator)) {
      if (!Array.isArray(node.value) || !node.value.length)
        errors.push({ path: node.id, message: "Liste en az bir değer içermeli." });
      continue;
    }
    if (field.type === "date") {
      if (typeof node.value !== "string" || !ISO_DATE.test(node.value))
        errors.push({ path: node.id, message: "Geçerli bir tarih girin." });
      if (RANGE_OPERATORS.has(node.operator) && (typeof node.valueTo !== "string" || !ISO_DATE.test(node.valueTo)))
        errors.push({ path: node.id, message: "Bitiş tarihi gerekli." });
      continue;
    }
    if (field.type === "number" || field.type === "money") {
      if (!Number.isFinite(Number(node.value)))
        errors.push({ path: node.id, message: "Sayısal değer girin." });
      if (RANGE_OPERATORS.has(node.operator) && !Number.isFinite(Number(node.valueTo)))
        errors.push({ path: node.id, message: "Aralık için ikinci değer gerekli." });
      continue;
    }
    if (typeof node.value !== "string" || !node.value.length)
      errors.push({ path: node.id, message: "Değer girin." });
  }
  return errors;
}

// ── date helpers ─────────────────────────────────────────────────────────────
function addDaysIso(date: string, days: number): string {
  const ms = Date.parse(`${date}T00:00:00Z`) + days * 86_400_000;
  return new Date(ms).toISOString().slice(0, 10);
}
function startOfWeek(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  const dow = (d.getUTCDay() + 6) % 7; // Monday = 0
  return addDaysIso(date, -dow);
}
function monthRange(date: string): [string, string] {
  const [y, m] = date.split("-").map(Number);
  const start = `${date.slice(0, 8)}01`;
  const nextMonth = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`;
  return [start, nextMonth];
}

/** Resolve a date operator to an inclusive [start, endExclusive) window, or a
 *  simple comparison for the value-carrying operators. */
function dateWindow(
  operator: ReservationFilterOperator,
  today: string,
  value?: unknown,
): [string, string] | null {
  switch (operator) {
    case "today": return [today, addDaysIso(today, 1)];
    case "yesterday": return [addDaysIso(today, -1), today];
    case "tomorrow": return [addDaysIso(today, 1), addDaysIso(today, 2)];
    case "this_week": { const s = startOfWeek(today); return [s, addDaysIso(s, 7)]; }
    case "next_7_days": return [today, addDaysIso(today, 7)];
    case "this_month": return monthRange(today);
    case "last_n_days": { const n = Number(value); return [addDaysIso(today, -n + 1), addDaysIso(today, 1)]; }
    default: return null;
  }
}

function normText(value: unknown): string {
  return String(value ?? "")
    .toLocaleLowerCase("tr")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/ı/g, "i")
    .trim();
}

function evaluateCondition(
  row: FilterableReservationRow,
  condition: ReservationFilterCondition,
  today: string,
): boolean {
  const field = FIELD_BY_ID.get(condition.field);
  if (!field) return false; // unknown field never matches (validated upstream)
  const raw = field.get(row);
  const op = condition.operator;

  if (op === "is_empty") return raw == null || String(raw).trim() === "";
  if (op === "not_empty") return !(raw == null || String(raw).trim() === "");
  if (field.type === "boolean") return op === "is_true" ? raw === true : raw !== true;

  if (field.type === "date") {
    // Stay-overlap: a stay [checkIn, checkOut) overlaps [start, end] when
    // check_in <= end AND check_out > start (check-out day itself is free).
    if (field.id === "stay") {
      const window =
        dateWindow(op, today, condition.value) ??
        (op === "overlaps" || op === "between"
          ? ([String(condition.value), String(condition.valueTo)] as [string, string])
          : null);
      if (window) {
        const [start, end] = window;
        const endInclusive = dateWindow(op, today, condition.value) ? addDaysIso(end, -1) : end;
        return row.checkIn <= endInclusive && row.checkOut > start;
      }
      return false;
    }
    const dateValue = typeof raw === "string" && ISO_DATE.test(raw) ? raw : null;
    if (dateValue == null) return false;
    const window = dateWindow(op, today, condition.value);
    if (window) return dateValue >= window[0] && dateValue < window[1];
    const target = String(condition.value ?? "");
    switch (op) {
      case "on": return dateValue === target;
      case "not_on": return dateValue !== target;
      case "before": return dateValue < target;
      case "on_or_before": return dateValue <= target;
      case "after": return dateValue > target;
      case "on_or_after": return dateValue >= target;
      case "between": return dateValue >= target && dateValue <= String(condition.valueTo ?? "");
      case "not_between": return !(dateValue >= target && dateValue <= String(condition.valueTo ?? ""));
      default: return false;
    }
  }

  if (field.type === "number" || field.type === "money") {
    const num = typeof raw === "number" ? raw : Number(raw);
    if (!Number.isFinite(num)) return false;
    const a = Number(condition.value);
    const b = Number(condition.valueTo);
    switch (op) {
      case "eq": return num === a;
      case "neq": return num !== a;
      case "gt": return num > a;
      case "gte": return num >= a;
      case "lt": return num < a;
      case "lte": return num <= a;
      case "between": return num >= a && num <= b;
      case "not_between": return !(num >= a && num <= b);
      default: return false;
    }
  }

  // text / enum
  const text = normText(raw);
  if (LIST_OPERATORS.has(op)) {
    const list = (Array.isArray(condition.value) ? condition.value : []).map(normText);
    const hit = field.type === "enum" ? list.includes(normText(raw)) : list.some((v) => text === v);
    return op === "in" ? hit : !hit;
  }
  const target = normText(condition.value);
  switch (op) {
    case "eq": return text === target;
    case "neq": return text !== target;
    case "contains": return text.includes(target);
    case "not_contains": return !text.includes(target);
    case "starts_with": return text.startsWith(target);
    case "ends_with": return text.endsWith(target);
    default: return false;
  }
}

/** Pure evaluation of the whole AST — shared by client preview and server. */
export function evaluateFilterGroup(
  row: FilterableReservationRow,
  group: ReservationFilterGroup,
  today: string,
): boolean {
  const active = group.conditions.filter(
    (node) => isFilterGroup(node) || !node.disabled,
  );
  if (!active.length) return true;
  const results = active.map((node) =>
    isFilterGroup(node)
      ? evaluateFilterGroup(row, node, today)
      : evaluateCondition(row, node, today),
  );
  return group.combinator === "and" ? results.every(Boolean) : results.some(Boolean);
}

export function countActiveConditions(group: ReservationFilterGroup): number {
  return group.conditions.reduce<number>(
    (sum, node) =>
      sum + (isFilterGroup(node) ? countActiveConditions(node) : node.disabled ? 0 : 1),
    0,
  );
}

let filterIdCounter = 0;
export function nextFilterId(prefix = "f"): string {
  filterIdCounter += 1;
  return `${prefix}${filterIdCounter}-${Date.now().toString(36)}`;
}

export function emptyFilterGroup(): ReservationFilterGroup {
  return { id: nextFilterId("g"), combinator: "and", conditions: [] };
}

/** Human chip text for one condition (active-filter chips). */
export function describeCondition(condition: ReservationFilterCondition): string {
  const field = FIELD_BY_ID.get(condition.field);
  const fieldLabel = field?.label ?? condition.field;
  const opLabel = OPERATOR_LABELS[condition.operator] ?? condition.operator;
  if (VALUELESS_OPERATORS.has(condition.operator)) return `${fieldLabel}: ${opLabel}`;
  if (LIST_OPERATORS.has(condition.operator)) {
    const list = Array.isArray(condition.value) ? condition.value : [];
    const labels = field?.options
      ? list.map((v) => field.options?.find(([val]) => val === v)?.[1] ?? String(v))
      : list.map(String);
    return `${fieldLabel} ${opLabel}: ${labels.join(", ")}`;
  }
  const money = field?.type === "money";
  const fmt = (v: unknown) => (money ? String(Number(v) / 100) : String(v ?? ""));
  if (RANGE_OPERATORS.has(condition.operator))
    return `${fieldLabel} ${opLabel} ${fmt(condition.value)} – ${fmt(condition.valueTo)}`;
  if (condition.operator === "last_n_days") return `${fieldLabel}: son ${condition.value} gün`;
  const valueLabel = field?.options?.find(([val]) => val === condition.value)?.[1];
  return `${fieldLabel} ${opLabel} ${valueLabel ?? fmt(condition.value)}`;
}

// ── quick views: one-click filters expressed through the SAME model ──────────
export type ReservationQuickView = { id: string; label: string; build: () => ReservationFilterGroup };

const cond = (
  field: string,
  operator: ReservationFilterOperator,
  value?: unknown,
  valueTo?: unknown,
): ReservationFilterCondition => ({ id: nextFilterId("c"), field, operator, value, valueTo });
const andGroup = (...conditions: (ReservationFilterCondition | ReservationFilterGroup)[]): ReservationFilterGroup => ({
  id: nextFilterId("g"),
  combinator: "and",
  conditions,
});

export const RESERVATION_QUICK_VIEWS: ReservationQuickView[] = [
  { id: "all", label: "Tümü", build: () => emptyFilterGroup() },
  {
    id: "arrivals-today",
    label: "Bugün Giriş",
    build: () => andGroup(cond("check_in", "today"), cond("status", "in", ["confirmed", "checked_in"])),
  },
  { id: "departures-today", label: "Bugün Çıkış", build: () => andGroup(cond("check_out", "today")) },
  {
    id: "pending-arrivals",
    label: "Bekleyen Giriş",
    build: () => andGroup(cond("status", "eq", "confirmed"), cond("check_in", "on_or_before", "__today__")),
  },
  { id: "in-house", label: "Konaklayan", build: () => andGroup(cond("status", "eq", "checked_in")) },
  { id: "open-balances", label: "Açık Bakiye", build: () => andGroup(cond("balance", "gt", 0), cond("status", "not_in", ["cancelled"])) },
  { id: "vip", label: "VIP", build: () => andGroup(cond("vip", "is_true")) },
  { id: "unassigned", label: "Odasız", build: () => andGroup(cond("has_room", "is_false"), cond("status", "in", ["inquiry", "confirmed"])) },
  { id: "no-show", label: "No-Show", build: () => andGroup(cond("status", "eq", "no_show")) },
  { id: "cancelled", label: "İptaller", build: () => andGroup(cond("status", "eq", "cancelled")) },
  { id: "future", label: "Gelecek", build: () => andGroup(cond("status", "eq", "confirmed"), cond("check_in", "after", "__today__")) },
];

/** Materialize a quick view for a concrete "today" (replaces the placeholder). */
export function buildQuickView(id: string, today: string): ReservationFilterGroup | null {
  const view = RESERVATION_QUICK_VIEWS.find((entry) => entry.id === id);
  if (!view) return null;
  const group = view.build();
  const walk = (g: ReservationFilterGroup) => {
    for (const node of g.conditions) {
      if (isFilterGroup(node)) walk(node);
      else if (node.value === "__today__") node.value = today;
    }
  };
  walk(group);
  return group;
}
