"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { Dictionary } from "@/lib/i18n";
import type { ReservationStatus } from "@/types/domain";

type WorkspaceKind = "reservation" | "folio" | "invoice" | "guest";
type WorkspacePayload = {
  id?: string;
  title?: string;
  subtitle?: string;
  guestName?: string;
  status?: string;
  statusLabel?: string;
  room?: string;
  arrival?: string;
  departure?: string;
  balance?: string;
  vip?: boolean;
  draft?: Record<string, string>;
};
type Workspace = {
  uid: string;
  kind: WorkspaceKind;
  payload: WorkspacePayload;
  x: number;
  y: number;
  w: number;
  h: number;
  z: number;
  minimized?: boolean;
};
type Labels = Dictionary["workspace"];

declare global {
  interface WindowEventMap {
    "pms:open-workspace": CustomEvent<{
      kind: WorkspaceKind;
      payload?: WorkspacePayload;
    }>;
    "pms:context-menu": CustomEvent<{
      x: number;
      y: number;
      payload: WorkspacePayload;
      source?: "touch" | "mouse";
    }>;
  }
}

const tabKeys = {
  reservation: ["overview", "guest", "stay", "folio", "actions"],
  folio: ["ledger", "payments", "invoices", "balance"],
  invoice: ["details", "items", "vat", "pdf"],
  guest: ["profile", "contact", "stays", "notes"],
} satisfies Record<WorkspaceKind, readonly string[]>;

export function openPmsWorkspace(
  kind: WorkspaceKind,
  payload: WorkspacePayload = {},
) {
  window.dispatchEvent(
    new CustomEvent("pms:open-workspace", { detail: { kind, payload } }),
  );
}

function useBreakpoint() {
  const [bp, setBp] = useState<"mobile" | "tablet" | "desktop">("desktop");
  useEffect(() => {
    const update = () =>
      setBp(
        window.innerWidth < 768
          ? "mobile"
          : window.innerWidth < 1024
            ? "tablet"
            : "desktop",
      );
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);
  return bp;
}

export function PmsWorkspaceManager({
  children,
  labels,
}: {
  children: React.ReactNode;
  labels: Labels;
}) {
  const [windows, setWindows] = useState<Workspace[]>([]);
  const [z, setZ] = useState(60);
  const [summary, setSummary] = useState<WorkspacePayload | null>(null);
  const [menu, setMenu] = useState<{
    x: number;
    y: number;
    payload: WorkspacePayload;
    source?: "touch" | "mouse";
  } | null>(null);
  const bp = useBreakpoint();
  const topWorkspace = windows
    .filter((w) => !w.minimized)
    .sort((a, b) => b.z - a.z)[0];
  const scrollLocked = bp !== "desktop" && Boolean(topWorkspace || menu);

  useEffect(() => {
    const locked = scrollLocked;
    if (!locked) return;
    const previousOverflow = document.body.style.overflow;
    const previousPadding = document.body.style.paddingRight;
    const scrollbarWidth =
      window.innerWidth - document.documentElement.clientWidth;
    document.body.style.overflow = "hidden";
    if (scrollbarWidth > 0)
      document.body.style.paddingRight = `${scrollbarWidth}px`;
    return () => {
      document.body.style.overflow = previousOverflow;
      document.body.style.paddingRight = previousPadding;
    };
  }, [scrollLocked]);

  useEffect(() => {
    function onOpen(event: WindowEventMap["pms:open-workspace"]) {
      const { kind, payload = {} } = event.detail;
      if (bp === "desktop") setSummary(payload);
      setZ((value) => value + 1);
      setWindows((current) => {
        const existing = current.find(
          (w) => w.kind === kind && w.payload.id && w.payload.id === payload.id,
        );
        if (existing)
          return current.map((w) =>
            w.uid === existing.uid ? { ...w, minimized: false, z: z + 1 } : w,
          );
        const index = current.length % 4;
        return [
          ...current,
          {
            uid: `${kind}-${payload.id ?? crypto.randomUUID()}`,
            kind,
            payload,
            x: 56 + index * 32,
            y: 72 + index * 28,
            w: kind === "folio" ? 1180 : 1080,
            h: 720,
            z: z + 1,
          },
        ];
      });
    }
    function onMenu(event: WindowEventMap["pms:context-menu"]) {
      const source = bp === "mobile" ? "touch" : event.detail.source;
      setMenu({ ...event.detail, source });
    }
    window.addEventListener("pms:open-workspace", onOpen);
    window.addEventListener("pms:context-menu", onMenu);
    return () => {
      window.removeEventListener("pms:open-workspace", onOpen);
      window.removeEventListener("pms:context-menu", onMenu);
    };
  }, [z, bp]);

  return (
    <>
      {children}
      {bp === "desktop" && summary ? (
        <QuickSummary
          payload={summary}
          labels={labels}
          onClose={() => setSummary(null)}
        />
      ) : null}
      {menu ? (
        <UniversalContextMenu
          menu={menu}
          labels={labels}
          mobile={bp === "mobile" || menu.source === "touch"}
          onClose={() => setMenu(null)}
        />
      ) : null}
      {bp === "desktop" ? (
        <div className="fixed inset-0 z-[55] pointer-events-none hidden lg:block">
          {windows.map((workspace) => (
            <WorkspaceWindow
              key={workspace.uid}
              labels={labels}
              workspace={workspace}
              bringToFront={() => {
                setZ((v) => v + 1);
                setWindows((list) =>
                  list.map((w) =>
                    w.uid === workspace.uid ? { ...w, z: z + 1 } : w,
                  ),
                );
              }}
              update={(patch) =>
                setWindows((list) =>
                  list.map((w) =>
                    w.uid === workspace.uid ? { ...w, ...patch } : w,
                  ),
                )
              }
              close={() =>
                setWindows((list) =>
                  list.filter((w) => w.uid !== workspace.uid),
                )
              }
            />
          ))}
        </div>
      ) : null}
      {bp !== "desktop" && topWorkspace ? (
        <WorkspaceSheet
          labels={labels}
          workspace={topWorkspace}
          tablet={bp === "tablet"}
          close={() =>
            setWindows((list) => list.filter((w) => w.uid !== topWorkspace.uid))
          }
        />
      ) : null}
    </>
  );
}

function titleFor(kind: WorkspaceKind, labels: Labels) {
  return labels.titles[kind];
}
function tabsFor(kind: WorkspaceKind, labels: Labels) {
  return tabKeys[kind].map(
    (key) => (labels.tabs[kind] as Record<string, string>)[key],
  );
}

function QuickSummary({
  payload,
  labels,
  onClose,
}: {
  payload: WorkspacePayload;
  labels: Labels;
  onClose: () => void;
}) {
  return (
    <aside className="fixed inset-y-0 right-0 z-[50] w-full max-w-[420px] overflow-y-auto border-l bg-white p-5 shadow-2xl sm:top-14">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-blue-700">
            {labels.quickSummary}
          </p>
          <h2 className="text-xl font-bold">
            {payload.guestName ?? payload.title ?? labels.selection}
          </h2>
        </div>
        <Button size="sm" variant="ghost" onClick={onClose}>
          {labels.close}
        </Button>
      </div>
      <InfoGrid payload={payload} labels={labels} />
      <ActionButtons payload={payload} labels={labels} />
    </aside>
  );
}

function WorkspaceSheet({
  workspace,
  labels,
  tablet,
  close,
}: {
  workspace: Workspace;
  labels: Labels;
  tablet: boolean;
  close: () => void;
}) {
  const [activeTab, setActiveTab] = useState(
    tabsFor(workspace.kind, labels)[0],
  );
  return (
    <div
      className="fixed inset-0 z-[90] bg-slate-950/50 p-0 md:grid md:place-items-center md:p-4"
      onClick={close}
    >
      <section
        className={cn(
          "flex h-dvh min-h-dvh w-full flex-col overflow-hidden bg-white shadow-2xl",
          tablet && "h-[90dvh] min-h-0 max-h-[90dvh] max-w-[95vw] rounded-2xl",
        )}
        onClick={(e) => e.stopPropagation()}
      >
        <header className="shrink-0 border-b bg-slate-900 px-4 py-3 text-white pt-[max(0.75rem,env(safe-area-inset-top))]">
          <div className="flex items-center gap-3">
            <div className="min-w-0 flex-1">
              <p className="text-xs uppercase tracking-wide text-slate-300">
                {titleFor(workspace.kind, labels)}
              </p>
              <h2 className="truncate font-semibold">
                {workspace.payload.title ??
                  workspace.payload.guestName ??
                  workspace.payload.id ??
                  labels.newWorkspace}
              </h2>
            </div>
            <button className="rounded-lg px-3 py-2" onClick={close}>
              {labels.close}
            </button>
          </div>
        </header>
        <nav className="flex shrink-0 gap-1 overflow-x-auto border-b bg-slate-50 px-3 py-2">
          {tabsFor(workspace.kind, labels).map((tab) => (
            <button
              key={tab}
              className={cn(
                "whitespace-nowrap rounded-lg px-3 py-2 text-sm",
                activeTab === tab
                  ? "bg-white shadow-sm"
                  : "text-muted-foreground",
              )}
              onClick={() => setActiveTab(tab)}
            >
              {tab}
            </button>
          ))}
        </nav>
        <WorkspaceBody workspace={workspace} tab={activeTab} labels={labels} />
        <footer className="shrink-0 border-t bg-white p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <ActionButtons payload={workspace.payload} labels={labels} compact />
        </footer>
      </section>
    </div>
  );
}

function WorkspaceWindow({
  workspace,
  labels,
  bringToFront,
  update,
  close,
}: {
  workspace: Workspace;
  labels: Labels;
  bringToFront: () => void;
  update: (patch: Partial<Workspace>) => void;
  close: () => void;
}) {
  const [activeTab, setActiveTab] = useState(
    tabsFor(workspace.kind, labels)[0],
  );
  const drag = useRef<{ dx: number; dy: number } | null>(null);
  const resize = useRef<{ x: number; y: number; w: number; h: number } | null>(
    null,
  );
  useEffect(() => {
    function move(event: PointerEvent) {
      if (drag.current)
        update({
          x: event.clientX - drag.current.dx,
          y: event.clientY - drag.current.dy,
        });
      if (resize.current)
        update({
          w: Math.max(720, resize.current.w + event.clientX - resize.current.x),
          h: Math.max(460, resize.current.h + event.clientY - resize.current.y),
        });
    }
    function up() {
      drag.current = null;
      resize.current = null;
    }
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
  }, [update]);
  const style = useMemo(
    () => ({
      left: workspace.x,
      top: workspace.y,
      width: `min(${workspace.w}px, 95vw)`,
      height: `min(${workspace.h}px, 90dvh)`,
      zIndex: workspace.z,
    }),
    [workspace],
  );
  if (workspace.minimized)
    return (
      <button
        className="pointer-events-auto fixed bottom-3 rounded-xl border bg-white px-3 py-2 text-sm shadow-xl"
        style={{ left: workspace.x, zIndex: workspace.z }}
        onClick={() => update({ minimized: false })}
      >
        {workspace.payload.title ?? titleFor(workspace.kind, labels)}
      </button>
    );
  return (
    <section
      className="pointer-events-auto fixed flex overflow-hidden rounded-2xl border bg-white shadow-2xl"
      style={style}
      onPointerDown={bringToFront}
    >
      <div className="flex min-w-0 flex-1 flex-col">
        <header
          className="flex cursor-move items-center gap-3 border-b bg-slate-900 px-4 py-2 text-white"
          onPointerDown={(event) => {
            drag.current = {
              dx: event.clientX - workspace.x,
              dy: event.clientY - workspace.y,
            };
          }}
        >
          <div className="min-w-0 flex-1">
            <p className="text-xs uppercase tracking-wide text-slate-300">
              {titleFor(workspace.kind, labels)}
            </p>
            <h2 className="truncate font-semibold">
              {workspace.payload.title ??
                workspace.payload.guestName ??
                workspace.payload.id ??
                labels.newWorkspace}
            </h2>
          </div>
          <button
            onPointerDown={(e) => e.stopPropagation()}
            onClick={() => update({ minimized: true })}
          >
            —
          </button>
          <button onPointerDown={(e) => e.stopPropagation()} onClick={close}>
            ✕
          </button>
        </header>
        <nav className="flex gap-1 overflow-x-auto border-b bg-slate-50 px-3 py-2">
          {tabsFor(workspace.kind, labels).map((tab) => (
            <button
              key={tab}
              className={cn(
                "rounded-lg px-3 py-1.5 text-sm",
                activeTab === tab
                  ? "bg-white shadow-sm"
                  : "text-muted-foreground hover:bg-white",
              )}
              onClick={() => setActiveTab(tab)}
            >
              {tab}
            </button>
          ))}
        </nav>
        <WorkspaceBody workspace={workspace} tab={activeTab} labels={labels} />
      </div>
      <div
        className="absolute bottom-0 right-0 h-5 w-5 cursor-se-resize"
        onPointerDown={(event) => {
          resize.current = {
            x: event.clientX,
            y: event.clientY,
            w: workspace.w,
            h: workspace.h,
          };
        }}
      />
    </section>
  );
}

function WorkspaceBody({
  workspace,
  tab,
  labels,
}: {
  workspace: Workspace;
  tab: string;
  labels: Labels;
}) {
  const { payload } = workspace;
  const fullHref = payload.id
    ? `/reservations?selected=${payload.id}`
    : "/reservations?selected=new";
  return (
    <div className="min-h-0 flex-1 space-y-4 overflow-auto overscroll-contain p-4">
      <InfoGrid payload={payload} labels={labels} />
      {payload.status || payload.balance || payload.vip ? (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          {payload.statusLabel ?? payload.status ? (
            <span className="rounded-full bg-slate-100 px-3 py-1 font-medium capitalize">
              {payload.statusLabel ?? payload.status}
            </span>
          ) : null}
          {payload.vip ? (
            <span className="rounded-full bg-amber-100 px-3 py-1 font-semibold text-amber-800">
              VIP
            </span>
          ) : null}
          <span className="rounded-full bg-slate-50 px-3 py-1 text-muted-foreground">
            {labels.fields.balance}: {payload.balance ?? "—"}
          </span>
        </div>
      ) : null}
      <section className="rounded-xl border bg-slate-50 p-4">
        <h3 className="font-semibold">{tab}</h3>
        <p className="mt-1 text-sm text-muted-foreground">
          {labels.workspacePlaceholder}
        </p>
      </section>
      <a
        href={fullHref}
        className="inline-flex w-full items-center justify-center rounded-xl bg-blue-600 px-4 py-2.5 font-semibold text-white transition hover:bg-blue-700"
      >
        {labels.openFull}
      </a>
    </div>
  );
}
function InfoGrid({
  payload,
  labels,
}: {
  payload: WorkspacePayload;
  labels: Labels;
}) {
  return (
    <div className="mb-4 grid gap-3 sm:grid-cols-2 md:grid-cols-4">
      <Info label={labels.fields.guest} value={payload.guestName ?? "—"} />
      <Info label={labels.fields.room} value={payload.room ?? "—"} />
      <Info
        label={labels.fields.arrival}
        value={payload.arrival ?? payload.draft?.check_in ?? "—"}
      />
      <Info
        label={labels.fields.departure}
        value={payload.departure ?? payload.draft?.check_out ?? "—"}
      />
    </div>
  );
}
function Info({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border bg-slate-50 p-3">
      <p className="text-xs font-semibold uppercase text-muted-foreground">
        {label}
      </p>
      <p className="font-medium">{value}</p>
    </div>
  );
}
function ActionButtons({
  payload,
  labels,
  compact,
}: {
  payload: WorkspacePayload;
  labels: Labels;
  compact?: boolean;
}) {
  const fullHref = payload.id
    ? `/reservations?selected=${payload.id}`
    : "/reservations?selected=new";
  const actions: [WorkspaceKind, string][] = [
    ["folio", labels.actions.openFolio],
    ["invoice", labels.actions.createOpenInvoice],
    ["guest", labels.actions.openGuest],
  ];
  return (
    <div className={cn("grid gap-2", !compact && "mt-4")}>
      <a
        href={fullHref}
        className="inline-flex h-10 items-center justify-center rounded-xl bg-blue-600 px-4 text-sm font-semibold text-white transition hover:bg-blue-700"
      >
        {labels.openFull}
      </a>
      {actions.map(([kind, label]) => (
        <Button
          key={label}
          variant="secondary"
          onClick={() => openPmsWorkspace(kind, payload)}
        >
          {label}
        </Button>
      ))}
    </div>
  );
}

function UniversalContextMenu({
  menu,
  labels,
  mobile,
  onClose,
}: {
  menu: { x: number; y: number; payload: WorkspacePayload };
  labels: Labels;
  mobile: boolean;
  onClose: () => void;
}) {
  const status = menu.payload.status as ReservationStatus | undefined;
  const actions: { kind: WorkspaceKind; label: string; disabled?: boolean }[] =
    [
      { kind: "reservation", label: labels.actions.openReservation },
      { kind: "folio", label: labels.actions.openFolio },
      { kind: "invoice", label: labels.actions.createOpenInvoice },
      { kind: "reservation", label: labels.actions.recordPayment },
      { kind: "reservation", label: labels.actions.recordRefund },
      { kind: "guest", label: labels.actions.openGuest },
      {
        kind: "reservation",
        label: labels.actions.checkIn,
        disabled: status !== "confirmed",
      },
      {
        kind: "reservation",
        label: labels.actions.checkOut,
        disabled: status !== "checked_in",
      },
      { kind: "reservation", label: labels.actions.moveRoom },
      { kind: "reservation", label: labels.actions.changeDates },
      { kind: "reservation", label: labels.actions.addNote },
      { kind: "guest", label: labels.actions.markVip },
      {
        kind: "reservation",
        label: labels.actions.cancelReservation,
        disabled: !(status === "confirmed" || status === "inquiry"),
      },
    ];
  if (mobile)
    return (
      <>
        <button
          aria-label={labels.close}
          className="fixed inset-0 z-[80] touch-none bg-slate-950/45"
          onClick={onClose}
        />
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-x-0 bottom-0 z-[81] max-h-[80dvh] overflow-hidden rounded-t-3xl border bg-white shadow-2xl"
        >
          <div className="mx-auto mt-2 h-1.5 w-12 rounded-full bg-slate-300" />
          <div className="flex items-center justify-between border-b px-4 py-3">
            <strong>{labels.actionsTitle}</strong>
            <button className="rounded-lg px-3 py-2" onClick={onClose}>
              {labels.close}
            </button>
          </div>
          <div className="grid max-h-[calc(80dvh-4rem)] gap-2 overflow-y-auto overscroll-contain p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
            {actions.map((action, index) => (
              <button
                key={`${action.label}-${index}`}
                disabled={action.disabled}
                className="min-h-12 touch-manipulation select-none rounded-xl border px-4 py-3 text-left font-medium disabled:opacity-40"
                onClick={() => {
                  openPmsWorkspace(action.kind, menu.payload);
                  onClose();
                }}
              >
                {action.label}
              </button>
            ))}
          </div>
        </div>
      </>
    );
  const left = Math.min(menu.x, window.innerWidth - 260);
  const top = Math.min(menu.y, window.innerHeight - 420);
  return (
    <>
      <button
        aria-label={labels.close}
        className="fixed inset-0 z-[80] cursor-default"
        onClick={onClose}
      />
      <div
        className="fixed z-[81] grid min-w-56 gap-1 rounded-xl border bg-white p-2 text-sm shadow-2xl"
        style={{ left, top }}
      >
        {actions.map((action, index) => (
          <button
            key={`${action.label}-${index}`}
            disabled={action.disabled}
            type="button"
            className="rounded-lg px-3 py-2 text-left hover:bg-muted disabled:opacity-40"
            onClick={() => {
              openPmsWorkspace(action.kind, menu.payload);
              onClose();
            }}
          >
            {action.label}
          </button>
        ))}
      </div>
    </>
  );
}
