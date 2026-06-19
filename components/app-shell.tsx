import Link from "next/link";
import { logoutAction } from "@/server/actions/auth";
import { Button } from "@/components/ui/button";

const navItems = [
  { href: "/dashboard", label: "Dashboard" },
  { href: "/reservations", label: "Reservations" },
  { href: "/calendar", label: "Calendar" },
  { href: "/room-rack", label: "Room Rack" },
  { href: "/rooms", label: "Rooms" },
  { href: "/guests", label: "Guests" },
  { href: "/housekeeping", label: "Housekeeping" },
  { href: "/settings", label: "Settings" },
];

export function AppShell({
  children,
  userEmail,
  hotelName,
}: {
  children: React.ReactNode;
  userEmail: string;
  hotelName: string | null;
}) {
  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[17rem_1fr]">
      <aside className="border-b bg-card/90 backdrop-blur lg:min-h-screen lg:border-b-0 lg:border-r">
        <div className="flex items-center justify-between gap-4 px-5 py-4 lg:block lg:space-y-6">
          <div>
            <p className="text-xs font-medium uppercase tracking-[0.2em] text-muted-foreground">Hotel PMS</p>
            <h1 className="mt-1 line-clamp-1 text-lg font-semibold">{hotelName ?? "No hotel yet"}</h1>
          </div>
          <form action={logoutAction}>
            <Button type="submit" variant="ghost" size="sm">Logout</Button>
          </form>
        </div>

        <nav className="flex gap-2 overflow-x-auto px-5 pb-4 lg:block lg:space-y-1 lg:overflow-visible">
          {navItems.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className="whitespace-nowrap rounded-xl px-3 py-2 text-sm font-medium text-muted-foreground transition hover:bg-muted hover:text-foreground lg:block"
            >
              {item.label}
            </Link>
          ))}
        </nav>

        <div className="hidden px-5 py-4 text-xs text-muted-foreground lg:block">
          Logged in as<br />
          <span className="font-medium text-foreground">{userEmail}</span>
        </div>
      </aside>

      <main className="px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
        <div className="mx-auto max-w-6xl">{children}</div>
      </main>
    </div>
  );
}
