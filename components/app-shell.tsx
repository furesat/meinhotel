import Link from "next/link";
import { logoutAction } from "@/server/actions/auth";
import { Button } from "@/components/ui/button";
import { LanguageSwitcher } from "@/components/language-switcher";
import type { AppLanguage, getDictionary } from "@/lib/i18n";

type Dictionary = ReturnType<typeof getDictionary>;

const navItems: { href: string; key: keyof Dictionary }[] = [
  { href: "/dashboard", key: "dashboard" },
  { href: "/reservations", key: "reservations" },
  { href: "/calendar", key: "calendar" },
  { href: "/room-rack", key: "roomRack" },
  { href: "/rooms", key: "rooms" },
  { href: "/guests", key: "guests" },
  { href: "/housekeeping", key: "housekeeping" },
  { href: "/settings", key: "settings" },
];

export function AppShell({ children, userEmail, hotelName, language, dictionary }: { children: React.ReactNode; userEmail: string; hotelName: string | null; language: AppLanguage; dictionary: Dictionary }) {
  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[17rem_1fr]">
      <aside className="border-b bg-card/90 backdrop-blur lg:min-h-screen lg:border-b-0 lg:border-r">
        <div className="flex items-center justify-between gap-4 px-5 py-4 lg:block lg:space-y-6">
          <div>
            <p className="text-xs font-medium uppercase tracking-[0.2em] text-muted-foreground">Hotel PMS</p>
            <h1 className="mt-1 line-clamp-1 text-lg font-semibold">{hotelName ?? dictionary.noHotelYet}</h1>
          </div>
          <form action={logoutAction}>
            <Button type="submit" variant="ghost" size="sm">{dictionary.logout}</Button>
          </form>
        </div>

        <nav className="flex gap-2 overflow-x-auto px-5 pb-4 lg:block lg:space-y-1 lg:overflow-visible">
          {navItems.map((item) => (
            <Link key={item.href} href={item.href} className="whitespace-nowrap rounded-xl px-3 py-2 text-sm font-medium text-muted-foreground transition hover:bg-muted hover:text-foreground lg:block">
              {dictionary[item.key]}
            </Link>
          ))}
        </nav>

        <LanguageSwitcher language={language} label={dictionary.language} />

        <div className="hidden px-5 py-4 text-xs text-muted-foreground lg:block">
          {dictionary.loggedInAs}<br />
          <span className="font-medium text-foreground">{userEmail}</span>
        </div>
      </aside>

      <main className="px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
        <div className="mx-auto max-w-6xl">{children}</div>
      </main>
    </div>
  );
}
