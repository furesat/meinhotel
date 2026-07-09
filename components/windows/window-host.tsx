"use client";

import { useEffect, useRef, useState } from "react";
import { Minus, Square, X } from "@/components/ui/icons";
import type { AppLanguage } from "@/lib/i18n";
import { getWindowStrings } from "@/lib/windows/i18n";
import { topWindow as pickTop, type ManagedWindow } from "@/lib/windows/manager";
import { resolveWindowComponent } from "@/components/windows/registry";
import { useWindows } from "@/components/windows/window-context";

function useIsDesktop(): boolean {
  const [desktop, setDesktop] = useState(true);
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 768px)");
    const update = () => setDesktop(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);
  return desktop;
}

export function WindowHost({ language }: { language: AppLanguage }) {
  const ctx = useWindows();
  const s = getWindowStrings(language);
  const isDesktop = useIsDesktop();
  const { windows } = ctx;

  if (windows.length === 0) return null;

  const top = pickTop({ windows, nextZ: 0, cascade: 0 });
  const visible = windows.filter((w) => w.state !== "minimized");
  const renderable = isDesktop ? visible : top ? [top] : [];

  return (
    <>
      <div className="pointer-events-none fixed inset-0 z-40">
        {renderable.map((w) => (
          <WindowFrame key={w.id} win={w} isDesktop={isDesktop} isTop={top?.id === w.id} s={s} ctx={ctx} />
        ))}
      </div>
      <Taskbar windows={windows} topId={top?.id ?? null} s={s} ctx={ctx} />
    </>
  );
}

function WindowFrame({
  win,
  isDesktop,
  isTop,
  s,
  ctx,
}: {
  win: ManagedWindow;
  isDesktop: boolean;
  isTop: boolean;
  s: ReturnType<typeof getWindowStrings>;
  ctx: ReturnType<typeof useWindows>;
}) {
  const Content = resolveWindowComponent(win.type);
  const dragRef = useRef<{ dx: number; dy: number } | null>(null);

  const desktopStyle =
    win.state === "maximized"
      ? { left: 12, top: 12, right: 12, bottom: 64, zIndex: win.z }
      : {
          left: win.x,
          top: win.y,
          width: win.width,
          height: win.height,
          // Never overflow a small desktop viewport (e.g. a snapped half-screen
          // browser) — the taskbar reserves the bottom 64px.
          maxWidth: "calc(100vw - 16px)",
          maxHeight: "calc(100vh - 76px)",
          zIndex: win.z,
        };

  const onPointerDown = (e: React.PointerEvent) => {
    ctx.focusWindow(win.id);
    if (!isDesktop || win.state !== "normal") return;
    dragRef.current = { dx: e.clientX - win.x, dy: e.clientY - win.y };
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (!dragRef.current) return;
    ctx.moveWindow(win.id, Math.max(0, e.clientX - dragRef.current.dx), Math.max(0, e.clientY - dragRef.current.dy));
  };
  const onPointerUp = (e: React.PointerEvent) => {
    dragRef.current = null;
    try {
      (e.target as HTMLElement).releasePointerCapture(e.pointerId);
    } catch {
      // pointer capture may already be released
    }
  };

  return (
    <section
      role="dialog"
      aria-label={win.title}
      onMouseDown={() => ctx.focusWindow(win.id)}
      className={`pointer-events-auto absolute flex flex-col overflow-hidden border bg-white shadow-2xl ${
        isDesktop ? "rounded-2xl" : "inset-0"
      } ${isTop ? "ring-1 ring-blue-300" : ""}`}
      style={isDesktop ? desktopStyle : { zIndex: win.z }}
    >
      <header
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        className={`flex items-center justify-between gap-2 border-b bg-slate-50 px-3 py-2 ${isDesktop && win.state === "normal" ? "cursor-move" : ""}`}
      >
        <span className="truncate text-sm font-semibold">{win.title}</span>
        <div className="flex items-center gap-1">
          <IconButton label={s.minimize} onClick={() => ctx.minimizeWindow(win.id)}>
            <Minus size={16} aria-hidden="true" />
          </IconButton>
          {isDesktop ? (
            <IconButton label={win.state === "maximized" ? s.restore : s.maximize} onClick={() => ctx.toggleMaximize(win.id)}>
              <Square size={14} aria-hidden="true" />
            </IconButton>
          ) : null}
          <IconButton label={s.close} onClick={() => ctx.closeWindow(win.id)}>
            <X size={16} aria-hidden="true" />
          </IconButton>
        </div>
      </header>
      <div className="min-h-0 flex-1 overflow-auto p-4">
        <Content id={win.id} props={win.props} />
      </div>
    </section>
  );
}

function IconButton({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-200 hover:text-slate-800"
    >
      {children}
    </button>
  );
}

function Taskbar({
  windows,
  topId,
  s,
  ctx,
}: {
  windows: ManagedWindow[];
  topId: string | null;
  s: ReturnType<typeof getWindowStrings>;
  ctx: ReturnType<typeof useWindows>;
}) {
  return (
    <div className="pointer-events-auto fixed inset-x-0 bottom-0 z-50 flex items-center gap-2 overflow-x-auto border-t bg-white/95 px-3 py-2 backdrop-blur">
      <span className="shrink-0 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{s.windows}</span>
      {windows.map((w) => {
        const active = w.id === topId && w.state !== "minimized";
        return (
          <button
            key={w.id}
            type="button"
            onClick={() => (w.state === "minimized" ? ctx.restoreWindow(w.id) : ctx.focusWindow(w.id))}
            className={`flex shrink-0 items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-medium ${
              active ? "border-blue-300 bg-blue-50 text-blue-700" : "bg-white text-slate-600 hover:bg-slate-50"
            } ${w.state === "minimized" ? "opacity-60" : ""}`}
          >
            <span className="max-w-[12rem] truncate">{w.title}</span>
          </button>
        );
      })}
      <button
        type="button"
        onClick={ctx.closeAll}
        className="ml-auto shrink-0 rounded-lg px-3 py-1.5 text-xs font-medium text-slate-500 hover:bg-slate-100"
      >
        {s.closeAll}
      </button>
    </div>
  );
}
