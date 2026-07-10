import type { Metadata, Viewport } from "next";
import { Suspense } from "react";
import "./globals.css";
import { getAppLanguage } from "@/lib/i18n";
import { GlobalErrorBoundary } from "@/components/system/global-error-boundary";
import { NavigationProgress } from "@/components/system/navigation-progress";

const metadataBase = new URL(process.env.NEXT_PUBLIC_SITE_URL ?? "https://meinhotel.vercel.app");

export const metadata: Metadata = {
  metadataBase,
  title: "MeinHotel — MyHotel PMS",
  description: "MeinHotel — multi-tenant hotel property management system",
  icons: { icon: "/icon.png", apple: "/apple-icon.png" },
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
