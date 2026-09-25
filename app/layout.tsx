import type { Metadata, Viewport } from "next";
import { Suspense } from "react";
import "./globals.css";
import { getAppLanguage } from "@/lib/i18n";
import { GlobalErrorBoundary } from "@/components/system/global-error-boundary";
import { NavigationProgress } from "@/components/system/navigation-progress";

export const metadata: Metadata = {
  title: "MeinHotel — MyHotel PMS",
  description: "MeinHotel — multi-tenant hotel property management system",
  icons: { icon: "/icon.png", apple: "/apple-icon.png" },
  // iOS Safari otherwise rewrites phone numbers / dates / addresses into
  // links before React hydrates, which breaks hydration (React error #418)
  // on every screen showing a guest phone or the hotel's address. Explicit
  // tel:/mailto: links keep working.
  formatDetection: { telephone: false, date: false, address: false, email: false },
};

// Explicit mobile viewport: proper device-width scaling and pinch-zoom kept
// enabled (accessibility — receptionists zoom the dense timeline on phones).
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
  userScalable: true,
  viewportFit: "cover",
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const language = await getAppLanguage();
  return (
    <html lang={language}>
      <body><Suspense fallback={null}><NavigationProgress /></Suspense><GlobalErrorBoundary context="Root Application">{children}</GlobalErrorBoundary></body>
    </html>
  );
}
