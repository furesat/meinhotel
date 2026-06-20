"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type WorkspaceKind = "reservation" | "folio" | "invoice" | "guest";
type WorkspacePayload = { id?: string; title?: string; subtitle?: string; guestName?: string; status?: string; room?: string; arrival?: string; departure?: string; balance?: string; vip?: boolean; draft?: Record<string, string> };
type Workspace = { uid: string; kind: WorkspaceKind; payload: WorkspacePayload; x: number; y: number; w: number; h: number; z: number; minimized?: boolean };

declare global { interface WindowEventMap { "pms:open-workspace": CustomEvent<{ kind: WorkspaceKind; payload?: WorkspacePayload }>; "pms:context-menu": CustomEvent<{ x: number; y: number; payload: WorkspacePayload }>; } }

const tabs: Record<WorkspaceKind, string[]> = {
  reservation: ["Overview", "Guests", "Stay", "Notes", "History"],
  folio: ["Charges", "Payments", "Refunds", "Balance", "Audit"],
  invoice: ["Invoice", "VAT Breakdown", "PDF Preview", "Credit Notes"],
  guest: ["Profile", "Contact", "Documents", "Reservations", "Invoices", "Payments", "Preferences", "Notes"],
};

const titles: Record<WorkspaceKind, string> = { reservation: "Reservation Workspace", folio: "Folio Workspace", invoice: "Invoice Workspace", guest: "Guest Card Workspace" };

export function openPmsWorkspace(kind: WorkspaceKind, payload: WorkspacePayload = {}) {
  window.dispatchEvent(new CustomEvent("pms:open-workspace", { detail: { kind, payload } }));
}

export function PmsWorkspaceManager({ children }: { children: React.ReactNode }) {
  const [windows, setWindows] = useState<Workspace[]>([]);
  const [z, setZ] = useState(60);
  const [summary, setSummary] = useState<WorkspacePayload | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; payload: WorkspacePayload } | null>(null);

  useEffect(() => {
    function onOpen(event: WindowEventMap["pms:open-workspace"]) {
      const { kind, payload = {} } = event.detail;
      setSummary(payload);
      setZ((value) => value + 1);
      setWindows((current) => {
        const existing = current.find((w) => w.kind === kind && w.payload.id && w.payload.id === payload.id);
        if (existing) return current.map((w) => w.uid === existing.uid ? { ...w, minimized: false, z: z + 1 } : w);
        const index = current.length % 4;
        return [...current, { uid: `${kind}-${payload.id ?? crypto.randomUUID()}`, kind, payload, x: 56 + index * 32, y: 72 + index * 28, w: kind === "folio" ? 1180 : 1080, h: 720, z: z + 1 }];
      });
    }
    function onMenu(event: WindowEventMap["pms:context-menu"]) { setMenu(event.detail); }
    window.addEventListener("pms:open-workspace", onOpen);
    window.addEventListener("pms:context-menu", onMenu);
    return () => { window.removeEventListener("pms:open-workspace", onOpen); window.removeEventListener("pms:context-menu", onMenu); };
  }, [z]);

  return <>
    {children}
    {summary ? <QuickSummary payload={summary} onClose={() => setSummary(null)} /> : null}
    {menu ? <UniversalContextMenu menu={menu} onClose={() => setMenu(null)} /> : null}
    <div className="fixed inset-0 z-[55] pointer-events-none hidden md:block">{windows.map((workspace) => <WorkspaceWindow key={workspace.uid} workspace={workspace} bringToFront={() => { setZ((v) => v + 1); setWindows((list) => list.map((w) => w.uid === workspace.uid ? { ...w, z: z + 1 } : w)); }} update={(patch) => setWindows((list) => list.map((w) => w.uid === workspace.uid ? { ...w, ...patch } : w))} close={() => setWindows((list) => list.filter((w) => w.uid !== workspace.uid))} />)}</div>
    <div className="fixed inset-x-2 bottom-2 z-[70] flex flex-wrap gap-2 md:hidden">{windows.map((workspace) => <Button key={workspace.uid} size="sm" onClick={() => setWindows((list) => list.map((w) => w.uid === workspace.uid ? { ...w, minimized: false } : w))}>{workspace.payload.title ?? titles[workspace.kind]}</Button>)}</div>
  </>;
}

function QuickSummary({ payload, onClose }: { payload: WorkspacePayload; onClose: () => void }) {
  return <aside className="fixed inset-y-0 right-0 z-[50] w-full max-w-[420px] overflow-y-auto border-l bg-white p-5 shadow-2xl sm:top-14">
    <div className="flex items-start justify-between gap-3"><div><p className="text-xs font-semibold uppercase tracking-wide text-blue-700">Quick summary</p><h2 className="text-xl font-bold">{payload.guestName ?? payload.title ?? "Selection"}</h2></div><Button size="sm" variant="ghost" onClick={onClose}>Close</Button></div>
    <div className="mt-4 grid gap-2 text-sm">{[["Status", payload.status], ["Arrival", payload.arrival], ["Departure", payload.departure], ["Room", payload.room], ["Balance", payload.balance ?? "—"], ["Payment", "Open"], ["VIP", payload.vip ? "Yes" : "No"]].map(([label, value]) => <div key={label} className="rounded-xl border bg-slate-50 px-3 py-2"><p className="text-xs font-semibold uppercase text-muted-foreground">{label}</p><p className="font-medium">{value ?? "—"}</p></div>)}</div>
    <div className="mt-4 grid gap-2"><Button onClick={() => openPmsWorkspace("reservation", payload)}>Open Reservation</Button><Button variant="secondary" onClick={() => openPmsWorkspace("folio", payload)}>Open Folio</Button><Button variant="secondary" onClick={() => openPmsWorkspace("guest", payload)}>Open Guest</Button><Button variant="secondary" onClick={() => openPmsWorkspace("invoice", payload)}>Open Invoice</Button></div>
  </aside>;
}

function WorkspaceWindow({ workspace, bringToFront, update, close }: { workspace: Workspace; bringToFront: () => void; update: (patch: Partial<Workspace>) => void; close: () => void }) {
  const [activeTab, setActiveTab] = useState(tabs[workspace.kind][0]);
  const drag = useRef<{ dx: number; dy: number } | null>(null);
  const resize = useRef<{ x: number; y: number; w: number; h: number } | null>(null);
  useEffect(() => {
    function move(event: PointerEvent) { if (drag.current) update({ x: event.clientX - drag.current.dx, y: event.clientY - drag.current.dy }); if (resize.current) update({ w: Math.max(720, resize.current.w + event.clientX - resize.current.x), h: Math.max(460, resize.current.h + event.clientY - resize.current.y) }); }
    function up() { drag.current = null; resize.current = null; }
    window.addEventListener("pointermove", move); window.addEventListener("pointerup", up); return () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); };
  }, [update]);
  const style = useMemo(() => ({ left: workspace.x, top: workspace.y, width: `min(${workspace.w}px, 95vw)`, height: `min(${workspace.h}px, 90vh)`, zIndex: workspace.z }), [workspace]);
  if (workspace.minimized) return <button className="pointer-events-auto fixed bottom-3 rounded-xl border bg-white px-3 py-2 text-sm shadow-xl" style={{ left: workspace.x, zIndex: workspace.z }} onClick={() => update({ minimized: false })}>{workspace.payload.title ?? titles[workspace.kind]}</button>;
  return <section className="pointer-events-auto fixed flex overflow-hidden rounded-2xl border bg-white shadow-2xl" style={style} onPointerDown={bringToFront}>
    <div className="flex min-w-0 flex-1 flex-col"><header className="flex cursor-move items-center gap-3 border-b bg-slate-900 px-4 py-2 text-white" onPointerDown={(event) => { drag.current = { dx: event.clientX - workspace.x, dy: event.clientY - workspace.y }; }}><div className="min-w-0 flex-1"><p className="text-xs uppercase tracking-wide text-slate-300">{titles[workspace.kind]}</p><h2 className="truncate font-semibold">{workspace.payload.title ?? workspace.payload.guestName ?? workspace.payload.id ?? "New workspace"}</h2></div><button onPointerDown={(e) => e.stopPropagation()} onClick={() => update({ minimized: true })}>—</button><button onPointerDown={(e) => e.stopPropagation()} onClick={close}>✕</button></header><nav className="flex gap-1 overflow-x-auto border-b bg-slate-50 px-3 py-2">{tabs[workspace.kind].map((tab) => <button key={tab} className={cn("rounded-lg px-3 py-1.5 text-sm", activeTab === tab ? "bg-white shadow-sm" : "text-muted-foreground hover:bg-white")} onClick={() => setActiveTab(tab)}>{tab}</button>)}</nav><WorkspaceBody workspace={workspace} tab={activeTab} /></div><div className="absolute bottom-0 right-0 h-5 w-5 cursor-se-resize" onPointerDown={(event) => { resize.current = { x: event.clientX, y: event.clientY, w: workspace.w, h: workspace.h }; }} /></section>;
}

function WorkspaceBody({ workspace, tab }: { workspace: Workspace; tab: string }) {
  const rows = Array.from({ length: workspace.kind === "folio" ? 18 : 7 }, (_, index) => index + 1);
  return <div className="min-h-0 flex-1 overflow-auto p-4"><div className="mb-4 grid gap-3 md:grid-cols-4"><Info label="Guest" value={workspace.payload.guestName ?? "—"} /><Info label="Room" value={workspace.payload.room ?? "—"} /><Info label="Arrival" value={workspace.payload.arrival ?? workspace.payload.draft?.check_in ?? "—"} /><Info label="Departure" value={workspace.payload.departure ?? workspace.payload.draft?.check_out ?? "—"} /></div>{workspace.kind === "folio" ? <table className="w-full text-sm"><thead className="sticky top-0 bg-white text-left"><tr>{["Date","Reference","Description","Debit","Credit","Balance"].map((h) => <th key={h} className="border-b p-2">{h}</th>)}</tr></thead><tbody>{rows.map((row) => <tr key={row} className="border-b"><td className="p-2">—</td><td className="p-2">REF-{row}</td><td className="p-2">Ledger line placeholder loaded on demand</td><td className="p-2 text-right">—</td><td className="p-2 text-right">—</td><td className="p-2 text-right font-semibold">—</td></tr>)}</tbody></table> : <div className="rounded-xl border bg-slate-50 p-4"><h3 className="font-semibold">{tab}</h3><p className="mt-2 text-sm text-muted-foreground">Large PMS workspace area. Detailed data is loaded only when this window is opened; closing the window releases it from the client workspace manager.</p></div>}</div>;
}
function Info({ label, value }: { label: string; value: string }) { return <div className="rounded-xl border bg-slate-50 p-3"><p className="text-xs font-semibold uppercase text-muted-foreground">{label}</p><p className="font-medium">{value}</p></div>; }

function UniversalContextMenu({ menu, onClose }: { menu: { x: number; y: number; payload: WorkspacePayload }; onClose: () => void }) {
  const actions: [WorkspaceKind, string][] = [["reservation", "Open Reservation"], ["folio", "Open Folio"], ["invoice", "Create / Open Invoice"], ["guest", "Open Guest"], ["reservation", "Check In"], ["reservation", "Check Out"], ["reservation", "Move Room"], ["reservation", "Change Dates"], ["reservation", "Add Note"], ["guest", "Mark VIP"], ["reservation", "Cancel Reservation"]];
  return <><button aria-label="Close context menu" className="fixed inset-0 z-[80] cursor-default" onClick={onClose} /><div className="fixed z-[81] grid min-w-56 gap-1 rounded-xl border bg-white p-2 text-sm shadow-2xl" style={{ left: menu.x, top: menu.y }}>{actions.map(([kind, label], index) => <button key={`${label}-${index}`} type="button" className="rounded-lg px-3 py-2 text-left hover:bg-muted" onClick={() => { openPmsWorkspace(kind, menu.payload); onClose(); }}>{label}</button>)}</div></>;
}
