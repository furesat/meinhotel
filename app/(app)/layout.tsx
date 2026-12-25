import { AppShell } from "@/components/app-shell";
import { vacationRentalsEnabled } from "@/lib/vacation-rentals/i18n";
import { GlobalErrorBoundary } from "@/components/system/global-error-boundary";
import { WindowHost } from "@/components/windows/window-host";
import { WindowProvider } from "@/components/windows/window-context";
import { StatusTransitionDialogProvider } from "@/components/front-office/status-transition-dialog";
import { WindowsCommandPalette } from "@/components/front-office/windows-command-palette";
import { CurrentRoleProvider } from "@/components/auth/current-role";
import { LanguageProvider } from "@/components/i18n/language-context";
import { getCurrentMembership, requireUser } from "@/lib/auth";
import { getAccountStrings } from "@/lib/account/i18n";
import { usesKbs } from "@/lib/kbs/country";
import { getAppLanguage, getDictionary } from "@/lib/i18n";

// Applies the stored theme before the first paint; AppShell takes over after hydration.
const THEME_BEFORE_PAINT = `(function(d){var t="dark",n="comfortable";try{if(localStorage.getItem("meinhotel_design_theme")==="light")t="light";if(localStorage.getItem("meinhotel_design_density")==="compact")n="compact"}catch(e){}d.pmsTheme=t;d.pmsDensity=n})(document.documentElement.dataset)`;

export default async function ProtectedLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await requireUser();
  const membership = await getCurrentMembership(user.id);
  const currentHotel = membership?.hotel ?? null;
  const language = await getAppLanguage();
  const dictionary = getDictionary(language);

  return (
    <WindowProvider>
      <script dangerouslySetInnerHTML={{ __html: THEME_BEFORE_PAINT }} />
      <GlobalErrorBoundary context="Protected PMS Shell">
        <AppShell
          userEmail={user.email ?? ""}
          hotelName={currentHotel?.name ?? null}
          hotelTimezone={currentHotel?.timezone ?? "UTC"}
          language={language}
          nav={dictionary.nav}
          shell={dictionary.shell}
          modules={{ vacationRentals: vacationRentalsEnabled(currentHotel?.settings), kbs: usesKbs(currentHotel) }}
          accountLabel={getAccountStrings(language).accountTitle}
        >
          <CurrentRoleProvider role={membership?.role ?? ""}>
            <LanguageProvider language={language}>
              <StatusTransitionDialogProvider>{children}</StatusTransitionDialogProvider>
            </LanguageProvider>
          </CurrentRoleProvider>
        </AppShell>
      </GlobalErrorBoundary>
      <WindowsCommandPalette language={language} />
      <WindowHost language={language} />
    </WindowProvider>
  );
}
