import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { GlobalErrorBoundary } from "@/components/system/global-error-boundary";
import { NavigationProgress } from "@/components/system/navigation-progress";
import { WindowHost } from "@/components/windows/window-host";
import { WindowProvider } from "@/components/windows/window-context";
import { getCurrentHotel, requireUser } from "@/lib/auth";
import { getAppLanguage, getDictionary } from "@/lib/i18n";

export default async function ProtectedLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await requireUser();
  const currentHotel = await getCurrentHotel(user.id);
  const language = await getAppLanguage();
  const dictionary = getDictionary(language);

  return (
    <WindowProvider>
      <Suspense fallback={null}>
        <NavigationProgress />
      </Suspense>
      <GlobalErrorBoundary context="Protected PMS Shell">
        <AppShell
          userEmail={user.email ?? ""}
          hotelName={currentHotel?.name ?? null}
          language={language}
          nav={dictionary.nav}
          shell={dictionary.shell}
        >
          {children}
        </AppShell>
      </GlobalErrorBoundary>
      <WindowHost language={language} />
    </WindowProvider>
  );
}
