import type { Metadata } from "next";
import "./globals.css";
import { getAppLanguage } from "@/lib/i18n";
import { GlobalErrorBoundary } from "@/components/system/global-error-boundary";

export const metadata: Metadata = {
  title: "MeinHotel — MyHotel PMS",
  description: "MeinHotel — multi-tenant hotel property management system",
  icons: { icon: "/icon.png", apple: "/apple-icon.png" },
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const language = await getAppLanguage();
  return (
    <html lang={language}>
      <body><GlobalErrorBoundary context="Root Application">{children}</GlobalErrorBoundary></body>
    </html>
  );
}
