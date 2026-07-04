import type { Metadata } from "next";
import { Suspense } from "react";
import "./globals.css";
import { getAppLanguage } from "@/lib/i18n";
import { GlobalErrorBoundary } from "@/components/system/global-error-boundary";
import { NavigationProgress } from "@/components/system/navigation-progress";

export const metadata: Metadata = {
  title: "MeinHotel — MyHotel PMS",
  description: "MeinHotel — multi-tenant hotel property management system",
  icons: { icon: "/icon.png", apple: "/apple-icon.png" },
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const language = await getAppLanguage();
  return (
    <html lang={language}>
      <body><Suspense fallback={null}><NavigationProgress /></Suspense><GlobalErrorBoundary context="Root Application">{children}</GlobalErrorBoundary></body>
    </html>
  );
}
