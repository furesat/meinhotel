import { AppShell } from "@/components/app-shell";
import { getCurrentHotel, requireUser } from "@/lib/auth";

export default async function ProtectedLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const currentHotel = await getCurrentHotel(user.id);

  return (
    <AppShell userEmail={user.email ?? ""} hotelName={currentHotel?.name ?? null}>
      {children}
    </AppShell>
  );
}
