// Dedicated full-screen POS terminal chrome: no PMS sidebar/header. Auth and
// hotel context are enforced by middleware plus the page itself.

export default function PosTerminalLayout({ children }: { children: React.ReactNode }) {
  return <div className="bar-pos min-h-screen font-sans antialiased">{children}</div>;
}
