import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Hotel PMS MVP",
  description: "Phase 1 foundation for a multi-tenant hotel PMS",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="de">
      <body>{children}</body>
    </html>
  );
}
