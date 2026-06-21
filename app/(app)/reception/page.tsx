export const metadata = {
  title: "Resepsiyon | MeinHotel",
};

export default function ReceptionPage() {
  return (
    <div className="h-[calc(100vh-8.5rem)] min-h-[720px] overflow-hidden rounded-2xl border border-[var(--pms-border)] bg-[var(--pms-panel)] shadow-[var(--pms-shadow)]">
      <iframe
        title="Resepsiyon ekranı"
        src="/newdesign/Resepsiyon.dc.html"
        className="h-full w-full border-0"
        sandbox="allow-scripts allow-same-origin allow-forms allow-popups"
      />
    </div>
  );
}
