// ONE shared reservation-command registry for every reservation surface:
// Reception calendar bar menus, Reservations Center row context menus, the
// Reservations upper toolbar, the row "more" menu and the detail quick actions
// all resolve their actions from THIS list. No surface defines its own copy of
// status/navigation/financial business rules.
//
// Pure module (no React, no Supabase): availability rules are computed from an
// explicit reservation snapshot, and execution goes through an injected runtime
// whose functions receive EXPLICIT reservation ids — a command can never act on
// a stale "selected" state value.

export type ReservationCommandGroup =
  | "primary"
  | "stay"
  | "room"
  | "guest"
  | "financial"
  | "documents"
  | "administration";

/** Snapshot of one reservation, as both surfaces can provide it. Unknown
 *  optional facts (e.g. balance on a surface that has none) stay undefined and
 *  never disable a command — the server stays authoritative. */
export type ReservationCommandReservation = {
  id: string;
  status: string;
  checkIn: string;
  checkOut: string;
  roomId: string | null;
  roomNumber?: string | null;
  guestName?: string;
  email?: string | null;
  phone?: string | null;
  balanceCents?: number | null;
  folioLocked?: boolean | null;
};

export type ReservationCommandSurface =
  | "reception-calendar"
  | "reservations-table"
  | "reservations-toolbar"
  | "reservation-detail";

export type ReservationCommandContext = {
  hotelId: string;
  reservationIds: string[];
  reservations: ReservationCommandReservation[];
  surface: ReservationCommandSurface;
  currentUserRole: string;
  today: string;
};

export type ReservationCommandResult =
  | { ok: true; message?: string }
  | { ok: false; message: string };

/** Every side effect a command may perform. UI surfaces implement this with
 *  the existing hardened server actions + router — commands never touch tables. */
export type ReservationCommandRuntime = {
  navigate: (url: string) => void;
  openInNewTab: (url: string) => void;
  copyText: (text: string) => Promise<void> | void;
  /** Existing hardened status transition (check-in/out, confirm, cancel, no-show). */
  changeStatus: (
    reservationId: string,
    status: string,
  ) => Promise<ReservationCommandResult>;
  bulkCheckIn: (
    reservationIds: string[],
  ) => Promise<{ ok: boolean; count: number; skipped: number; error?: string }>;
  bulkMarkRoomsClean: (
    reservationIds: string[],
  ) => Promise<{ ok: boolean; count: number; error?: string }>;
  assignRoomAuto: (reservationId: string) => Promise<ReservationCommandResult>;
  clearRoom: (reservationId: string) => Promise<ReservationCommandResult>;
  setFolioLocked: (
    reservationId: string,
    locked: boolean,
  ) => Promise<ReservationCommandResult>;
  createInvoice: (reservationId: string) => Promise<ReservationCommandResult>;
  deleteReservation: (reservationId: string) => Promise<ReservationCommandResult>;
  exportCsv: (reservationIds: string[]) => void;
};

export type ReservationCommand = {
  id: string;
  /** Turkish operator label (UI language of both modules). */
  label: string;
  shortLabel?: string;
  glyph: string;
  group: ReservationCommandGroup;
  order: number;
  shortcut?: string;
  supportsSingle: boolean;
  supportsMultiple: boolean;
  destructive?: boolean;
  confirmation?: { title: string; message: string };
  isVisible: (context: ReservationCommandContext) => boolean;
  isEnabled: (context: ReservationCommandContext) => boolean;
  disabledReason?: (context: ReservationCommandContext) => string | null;
  execute: (
    context: ReservationCommandContext,
    runtime: ReservationCommandRuntime,
  ) => Promise<ReservationCommandResult> | ReservationCommandResult;
};

const one = (ctx: ReservationCommandContext) => ctx.reservations[0];
const single = (ctx: ReservationCommandContext) => ctx.reservationIds.length === 1;
const tab = (id: string, tabId: string, hash?: string) =>
  `/reservations?selected=${id}&tab=${tabId}${hash ? `#${hash}` : ""}`;
const ACTIVE = new Set(["inquiry", "confirmed", "checked_in"]);

/** The single source of truth. Every command here is REAL — it maps onto an
 *  implemented navigation target or hardened server action. Unimplemented
 *  operations (duplicate, messaging, …) are deliberately absent. */
export const RESERVATION_COMMANDS: ReservationCommand[] = [
  {
    id: "open",
    label: "Ayrıntıları aç",
    shortLabel: "Aç",
    glyph: "▤",
    group: "primary",
    order: 10,
    shortcut: "Enter",
    supportsSingle: true,
    supportsMultiple: false,
    isVisible: () => true,
    isEnabled: single,
    execute: (ctx, rt) => {
      rt.navigate(tab(ctx.reservationIds[0], "info"));
      return { ok: true };
    },
  },
  {
    id: "edit",
    label: "Düzenle",
    glyph: "✎",
    group: "primary",
    order: 20,
    shortcut: "F2",
    supportsSingle: true,
    supportsMultiple: false,
    isVisible: () => true,
    isEnabled: single,
    execute: (ctx, rt) => {
      const id = ctx.reservationIds[0];
      rt.navigate(`${tab(id, "info")}#reservation-form-${id}`);
      return { ok: true };
    },
  },
  {
    id: "check-in",
    label: "Check-in",
    glyph: "→",
    group: "stay",
    order: 10,
    supportsSingle: true,
    supportsMultiple: true,
    isVisible: (ctx) => ctx.reservations.some((r) => r.status === "confirmed"),
    isEnabled: (ctx) =>
      ctx.reservations.some((r) => r.status === "confirmed" && Boolean(r.roomId)),
    disabledReason: (ctx) => {
      const candidates = ctx.reservations.filter((r) => r.status === "confirmed");
      if (!candidates.length) return "Check-in yalnızca onaylı rezervasyonlar için yapılabilir.";
      if (!candidates.some((r) => r.roomId)) return "Check-in için önce oda atayın.";
      return null;
    },
    execute: async (ctx, rt) => {
      const eligible = ctx.reservations
        .filter((r) => r.status === "confirmed" && r.roomId)
        .map((r) => r.id);
      if (ctx.reservationIds.length === 1) {
        return rt.changeStatus(ctx.reservationIds[0], "checked_in");
      }
      const res = await rt.bulkCheckIn(eligible);
      if (!res.ok) return { ok: false, message: res.error ?? "Check-in başarısız." };
      return {
        ok: true,
        message: `${res.count} check-in yapıldı${res.skipped ? ` · ${res.skipped} atlandı` : ""}.`,
      };
    },
  },
  {
    id: "check-out",
    label: "Check-out",
    glyph: "←",
    group: "stay",
    order: 20,
    supportsSingle: true,
    supportsMultiple: false,
    isVisible: (ctx) => single(ctx) && one(ctx)?.status === "checked_in",
    isEnabled: (ctx) => one(ctx)?.status === "checked_in",
    disabledReason: (ctx) =>
      one(ctx)?.status === "checked_in" ? null : "Check-out yalnızca konaklayan rezervasyon için yapılabilir.",
    execute: (ctx, rt) => rt.changeStatus(ctx.reservationIds[0], "checked_out"),
  },
  {
    id: "confirm",
    label: "Onayla",
    glyph: "✓",
    group: "stay",
    order: 30,
    supportsSingle: true,
    supportsMultiple: false,
    isVisible: (ctx) => single(ctx) && one(ctx)?.status === "inquiry",
    isEnabled: () => true,
    execute: (ctx, rt) => rt.changeStatus(ctx.reservationIds[0], "confirmed"),
  },
  {
    id: "move-dates",
    label: "Tarihleri taşı",
    glyph: "⇄",
    group: "stay",
    order: 40,
    supportsSingle: true,
    supportsMultiple: false,
    isVisible: (ctx) => single(ctx) && ACTIVE.has(one(ctx)?.status ?? ""),
    isEnabled: () => true,
    execute: (ctx, rt) => {
      rt.navigate(`/reservations?moveDates=${ctx.reservationIds[0]}`);
      return { ok: true };
    },
  },
  {
    id: "cancel",
    label: "İptal et",
    glyph: "✕",
    group: "stay",
    order: 80,
    supportsSingle: true,
    supportsMultiple: false,
    destructive: true,
    confirmation: {
      title: "Rezervasyonu iptal et",
      message: "Rezervasyon iptal edilecek. Devam edilsin mi?",
    },
    isVisible: (ctx) =>
      single(ctx) && (one(ctx)?.status === "confirmed" || one(ctx)?.status === "inquiry"),
    isEnabled: () => true,
    execute: (ctx, rt) => rt.changeStatus(ctx.reservationIds[0], "cancelled"),
  },
  {
    id: "no-show",
    label: "No-show işaretle",
    glyph: "⊘",
    group: "stay",
    order: 90,
    supportsSingle: true,
    supportsMultiple: false,
    destructive: true,
    confirmation: {
      title: "No-show işaretle",
      message: "Rezervasyon no-show olarak işaretlenecek. Devam edilsin mi?",
    },
    isVisible: (ctx) => single(ctx) && one(ctx)?.status === "confirmed",
    isEnabled: () => true,
    execute: (ctx, rt) => rt.changeStatus(ctx.reservationIds[0], "no_show"),
  },
  {
    id: "assign-room",
    label: "Oda ata (otomatik)",
    glyph: "⌂",
    group: "room",
    order: 10,
    supportsSingle: true,
    supportsMultiple: false,
    isVisible: (ctx) =>
      single(ctx) &&
      !one(ctx)?.roomId &&
      (one(ctx)?.status === "confirmed" || one(ctx)?.status === "inquiry"),
    isEnabled: () => true,
    execute: (ctx, rt) => rt.assignRoomAuto(ctx.reservationIds[0]),
  },
  {
    id: "clear-room",
    label: "Oda atamasını kaldır",
    glyph: "⌂",
    group: "room",
    order: 20,
    supportsSingle: true,
    supportsMultiple: false,
    isVisible: (ctx) =>
      single(ctx) &&
      Boolean(one(ctx)?.roomId) &&
      (one(ctx)?.status === "confirmed" || one(ctx)?.status === "inquiry"),
    isEnabled: () => true,
    execute: (ctx, rt) => rt.clearRoom(ctx.reservationIds[0]),
  },
  {
    id: "change-room",
    label: "Oda değiştir",
    glyph: "⇆",
    group: "room",
    order: 30,
    supportsSingle: true,
    supportsMultiple: false,
    isVisible: (ctx) => single(ctx) && ACTIVE.has(one(ctx)?.status ?? ""),
    isEnabled: () => true,
    execute: (ctx, rt) => {
      const id = ctx.reservationIds[0];
      rt.navigate(`${tab(id, "info")}#reservation-form-${id}`);
      return { ok: true };
    },
  },
  {
    id: "open-guest",
    label: "Misafir kartı",
    glyph: "☺",
    group: "guest",
    order: 10,
    supportsSingle: true,
    supportsMultiple: false,
    isVisible: () => true,
    isEnabled: single,
    execute: (ctx, rt) => {
      rt.navigate(tab(ctx.reservationIds[0], "guest"));
      return { ok: true };
    },
  },
  {
    id: "copy-guest-name",
    label: "Misafir adını kopyala",
    glyph: "⧉",
    group: "guest",
    order: 20,
    supportsSingle: true,
    supportsMultiple: false,
    isVisible: (ctx) => single(ctx) && Boolean(one(ctx)?.guestName),
    isEnabled: () => true,
    execute: async (ctx, rt) => {
      await rt.copyText(one(ctx)?.guestName ?? "");
      return { ok: true, message: "Misafir adı kopyalandı." };
    },
  },
  {
    id: "copy-phone",
    label: "Telefonu kopyala",
    glyph: "✆",
    group: "guest",
    order: 30,
    supportsSingle: true,
    supportsMultiple: false,
    isVisible: (ctx) => single(ctx) && Boolean(one(ctx)?.phone),
    isEnabled: () => true,
    execute: async (ctx, rt) => {
      await rt.copyText(one(ctx)?.phone ?? "");
      return { ok: true, message: "Telefon kopyalandı." };
    },
  },
  {
    id: "copy-email",
    label: "E-postayı kopyala",
    glyph: "✉",
    group: "guest",
    order: 40,
    supportsSingle: true,
    supportsMultiple: false,
    isVisible: (ctx) => single(ctx) && Boolean(one(ctx)?.email),
    isEnabled: () => true,
    execute: async (ctx, rt) => {
      await rt.copyText(one(ctx)?.email ?? "");
      return { ok: true, message: "E-posta kopyalandı." };
    },
  },
  {
    id: "copy-ref",
    label: "Rezervasyon no. kopyala",
    glyph: "#",
    group: "guest",
    order: 50,
    supportsSingle: true,
    supportsMultiple: false,
    isVisible: single,
    isEnabled: () => true,
    execute: async (ctx, rt) => {
      await rt.copyText(ctx.reservationIds[0]);
      return { ok: true, message: "Rezervasyon numarası kopyalandı." };
    },
  },
  {
    id: "open-folio",
    label: "Folyoyu aç",
    shortLabel: "Folyo",
    glyph: "≣",
    group: "financial",
    order: 10,
    supportsSingle: true,
    supportsMultiple: false,
    isVisible: () => true,
    isEnabled: single,
    execute: (ctx, rt) => {
      rt.navigate(tab(ctx.reservationIds[0], "folio"));
      return { ok: true };
    },
  },
  {
    id: "add-charge",
    label: "Harcama gir",
    glyph: "＋",
    group: "financial",
    order: 20,
    supportsSingle: true,
    supportsMultiple: false,
    isVisible: (ctx) => single(ctx) && ACTIVE.has(one(ctx)?.status ?? ""),
    isEnabled: (ctx) => one(ctx)?.folioLocked !== true,
    disabledReason: (ctx) =>
      one(ctx)?.folioLocked === true ? "Folyo kilitli — önce kilidi açın." : null,
    execute: (ctx, rt) => {
      rt.navigate(tab(ctx.reservationIds[0], "folio", "add-charge"));
      return { ok: true };
    },
  },
  {
    id: "add-payment",
    label: "Ödeme al",
    glyph: "₺",
    group: "financial",
    order: 30,
    supportsSingle: true,
    supportsMultiple: false,
    isVisible: (ctx) => single(ctx) && ACTIVE.has(one(ctx)?.status ?? ""),
    isEnabled: () => true,
    execute: (ctx, rt) => {
      rt.navigate(tab(ctx.reservationIds[0], "payments", "payment-form"));
      return { ok: true };
    },
  },
  {
    id: "open-invoices",
    label: "Faturaları aç",
    glyph: "🧾",
    group: "financial",
    order: 40,
    supportsSingle: true,
    supportsMultiple: false,
    isVisible: single,
    isEnabled: () => true,
    execute: (ctx, rt) => {
      rt.navigate(tab(ctx.reservationIds[0], "invoices"));
      return { ok: true };
    },
  },
  {
    id: "create-invoice",
    label: "Fatura oluştur",
    glyph: "🧾",
    group: "financial",
    order: 50,
    supportsSingle: true,
    supportsMultiple: false,
    isVisible: (ctx) => single(ctx) && ACTIVE.has(one(ctx)?.status ?? ""),
    isEnabled: () => true,
    execute: (ctx, rt) => rt.createInvoice(ctx.reservationIds[0]),
  },
  {
    id: "toggle-folio-lock",
    label: "Folyoyu kilitle",
    glyph: "🔒",
    group: "financial",
    order: 60,
    supportsSingle: true,
    supportsMultiple: false,
    isVisible: single,
    isEnabled: () => true,
    execute: (ctx, rt) =>
      rt.setFolioLocked(ctx.reservationIds[0], one(ctx)?.folioLocked !== true),
  },
  {
    id: "registration-form",
    label: "Kayıt formu",
    glyph: "🖋",
    group: "documents",
    order: 10,
    supportsSingle: true,
    supportsMultiple: false,
    isVisible: single,
    isEnabled: () => true,
    execute: (ctx, rt) => {
      rt.navigate(`/reservations/${ctx.reservationIds[0]}/registration`);
      return { ok: true };
    },
  },
  {
    id: "download-folio",
    label: "Folyoyu indir",
    glyph: "⤓",
    group: "documents",
    order: 20,
    supportsSingle: true,
    supportsMultiple: false,
    isVisible: single,
    isEnabled: () => true,
    execute: (ctx, rt) => {
      rt.openInNewTab(`/reservations/${ctx.reservationIds[0]}/folio`);
      return { ok: true };
    },
  },
  {
    id: "open-in-reception",
    label: "Oda planında aç",
    glyph: "▦",
    group: "documents",
    order: 30,
    supportsSingle: true,
    supportsMultiple: false,
    isVisible: (ctx) => single(ctx) && ctx.surface !== "reception-calendar",
    isEnabled: () => true,
    execute: (_ctx, rt) => {
      rt.navigate("/reception");
      return { ok: true };
    },
  },
  {
    id: "open-in-reservations",
    label: "Rezervasyon Merkezinde aç",
    glyph: "☰",
    group: "documents",
    order: 40,
    supportsSingle: true,
    supportsMultiple: false,
    isVisible: (ctx) => single(ctx) && ctx.surface === "reception-calendar",
    isEnabled: () => true,
    execute: (ctx, rt) => {
      rt.navigate(tab(ctx.reservationIds[0], "info"));
      return { ok: true };
    },
  },
  {
    id: "mark-rooms-clean",
    label: "Odaları temiz işaretle",
    glyph: "✦",
    group: "room",
    order: 40,
    supportsSingle: false,
    supportsMultiple: true,
    isVisible: (ctx) =>
      ctx.reservationIds.length > 1 && ctx.reservations.some((r) => r.roomId),
    isEnabled: () => true,
    execute: async (ctx, rt) => {
      const res = await rt.bulkMarkRoomsClean(ctx.reservationIds);
      if (!res.ok) return { ok: false, message: res.error ?? "Housekeeping güncellenemedi." };
      return { ok: true, message: `${res.count} oda “Temiz” işaretlendi.` };
    },
  },
  {
    id: "export-csv",
    label: "CSV dışa aktar",
    glyph: "⤓",
    group: "documents",
    order: 50,
    supportsSingle: true,
    supportsMultiple: true,
    isVisible: (ctx) => ctx.surface !== "reception-calendar",
    isEnabled: () => true,
    execute: (ctx, rt) => {
      rt.exportCsv(ctx.reservationIds);
      return { ok: true, message: `${ctx.reservationIds.length} rezervasyon CSV olarak indirildi.` };
    },
  },
  {
    id: "delete",
    label: "Rezervasyonu sil",
    glyph: "🗑",
    group: "administration",
    order: 10,
    supportsSingle: true,
    supportsMultiple: false,
    destructive: true,
    confirmation: {
      title: "Rezervasyonu sil",
      message: "Rezervasyon ve bağlı konaklama kayıtları kalıcı olarak silinecek. Devam edilsin mi?",
    },
    isVisible: single,
    isEnabled: () => true,
    execute: (ctx, rt) => rt.deleteReservation(ctx.reservationIds[0]),
  },
];

export type ResolvedReservationCommand = {
  command: ReservationCommand;
  enabled: boolean;
  disabledReason: string | null;
};

/** Commands applicable to the given context (visible + selection-count match),
 *  in group/order sequence, with their enabled state and disabled reason. */
export function commandsForContext(
  ctx: ReservationCommandContext,
): ResolvedReservationCommand[] {
  const multi = ctx.reservationIds.length > 1;
  return RESERVATION_COMMANDS.filter((command) => {
    if (!ctx.reservationIds.length) return false;
    if (multi && !command.supportsMultiple) return false;
    if (!multi && !command.supportsSingle) return false;
    return command.isVisible(ctx);
  })
    .map((command) => {
      const enabled = command.isEnabled(ctx);
      return {
        command,
        enabled,
        disabledReason: enabled ? null : command.disabledReason?.(ctx) ?? null,
      };
    })
    .sort((a, b) => groupRank(a.command.group) - groupRank(b.command.group) || a.command.order - b.command.order);
}

const GROUP_ORDER: ReservationCommandGroup[] = [
  "primary",
  "stay",
  "room",
  "financial",
  "guest",
  "documents",
  "administration",
];
function groupRank(group: ReservationCommandGroup): number {
  return GROUP_ORDER.indexOf(group);
}

export const RESERVATION_COMMAND_GROUP_LABELS: Record<ReservationCommandGroup, string> = {
  primary: "Rezervasyon",
  stay: "Konaklama",
  room: "Oda",
  financial: "Finans",
  guest: "Misafir",
  documents: "Belgeler",
  administration: "Yönetim",
};

/** Command ids a user may pin to the Reservations toolbar (max 7). Destructive
 *  commands keep their confirmation even when pinned. */
export const TOOLBAR_PINNABLE_COMMAND_IDS = [
  "open",
  "edit",
  "check-in",
  "check-out",
  "open-folio",
  "add-charge",
  "add-payment",
  "open-guest",
  "change-room",
  "open-invoices",
  "create-invoice",
] as const;

export const DEFAULT_TOOLBAR_FAVORITES: string[] = [
  "open",
  "edit",
  "check-in",
  "check-out",
  "open-folio",
  "add-payment",
];

/**
 * Normalize any surface's reservation data into the command snapshot. EVERY
 * caller (Reception calendar, Reservations table, room rack, detail) builds
 * its context through this, so room assignment always travels as the REAL
 * room id — never inferred from a display room number.
 */
export function toReservationCommandSnapshot(input: {
  id: string;
  status: string;
  checkIn?: string | null;
  checkOut?: string | null;
  roomId?: string | null;
  roomNumber?: string | null;
  guestName?: string | null;
  email?: string | null;
  phone?: string | null;
  balanceCents?: number | null;
  folioLocked?: boolean | null;
}): ReservationCommandReservation {
  return {
    id: input.id,
    status: input.status,
    checkIn: input.checkIn ?? "",
    checkOut: input.checkOut ?? "",
    roomId: input.roomId ?? null,
    roomNumber: input.roomNumber ?? null,
    guestName: input.guestName ?? undefined,
    email: input.email ?? null,
    phone: input.phone ?? null,
    balanceCents: input.balanceCents ?? null,
    folioLocked: input.folioLocked ?? null,
  };
}

export function getReservationCommand(id: string): ReservationCommand | undefined {
  return RESERVATION_COMMANDS.find((command) => command.id === id);
}
