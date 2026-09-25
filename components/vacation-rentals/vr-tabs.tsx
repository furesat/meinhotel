import Link from "next/link";

export type VrTab = { href: string; label: string };

/** Section tabs of the Ferienwohnungen module (scrolls sideways on a phone). */
export function VrTabs({ tabs, active }: { tabs: VrTab[]; active: string }) {
  return (
    <nav className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1">
      {tabs.map((tab) => (
        <Link
          key={tab.href}
          href={tab.href}
          className={`shrink-0 rounded-full border px-4 py-2 text-sm ${tab.href === active ? "border-primary bg-primary text-primary-foreground" : "bg-white text-slate-700"}`}
        >
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}
