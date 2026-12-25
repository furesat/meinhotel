/**
 * KBS is the Turkish police reporting system. Hotels elsewhere never see it in
 * the menu; the screen itself stays reachable by address.
 */
export function usesKbs(hotel: { country?: string | null; timezone?: string | null } | null | undefined): boolean {
  const country = (hotel?.country ?? "").trim();
  if (!country) return hotel?.timezone === "Europe/Istanbul";
  return /^(tr|tur|türkiye|turkiye|turkey|türkei)$/i.test(country);
}
