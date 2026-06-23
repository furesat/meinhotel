import type { Metadata } from "next";
import "./globals.css";
import { getAppLanguage } from "@/lib/i18n";
import { GlobalErrorBoundary } from "@/components/system/global-error-boundary";

export const metadata: Metadata = {
  title: "Hotel PMS MVP",
  description: "Phase 1 foundation for a multi-tenant hotel PMS",
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const language = await getAppLanguage();
  return (
    <html lang={language}>
      <body><GlobalErrorBoundary context="Root Application">{children}</GlobalErrorBoundary></body>
    </html>
  );
}
