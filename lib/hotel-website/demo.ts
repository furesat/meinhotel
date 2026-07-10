export type HotelWebsiteContent = {
  slug: string;
  name: string;
  location: string;
  tagline: string;
  shortDescription: string;
  rooms: number;
  seasons: string[];
  highlights: { title: string; text: string }[];
  experiences: { title: string; text: string }[];
  gallery: { title: string; alt: string; className: string }[];
};

export const FURES_PREMIUM_DEMO: HotelWebsiteContent = {
  slug: "fures-premium",
  name: "Fures Premium",
  location: "Zell am See, Austria",
  tagline: "Alpine design hotel for ski weeks, summer lakeside escapes and direct booking.",
  shortDescription:
    "A 60-room mountain hotel concept in Zell am See, built as a reusable PMS website template with the booking engine living on the same domain.",
  rooms: 60,
  seasons: ["Winter ski", "Summer hiking", "Lake Zell", "Wellness"],
  highlights: [
    { title: "60-room alpine base", text: "Compact premium room inventory for couples, families and active travelers." },
    { title: "Booking engine first", text: "Availability search sends guests straight into the live PMS booking flow for the same hotel slug." },
    { title: "Reusable per hotel", text: "The public website route is slug-based so each sold PMS installation can expose its own hotel site." },
  ],
  experiences: [
    { title: "Ski & glacier days", text: "Positioned for Zell am See winter tourism with ski storage, transfers and après-ski messaging." },
    { title: "Summer mountain weeks", text: "Copy and sections support hiking, lake days, cycling and panoramic wellness stays." },
    { title: "Direct-stay conversion", text: "Every major call to action routes to the same-domain booking engine instead of a disconnected microsite." },
  ],
  gallery: [
    { title: "Alpine façade", alt: "Illustrated alpine hotel façade with mountains behind it", className: "from-stone-900 via-stone-700 to-sky-300" },
    { title: "Mountain suite", alt: "Illustrated warm mountain hotel suite with panoramic window", className: "from-amber-900 via-stone-700 to-orange-200" },
    { title: "Lake summer", alt: "Illustrated Lake Zell summer view with mountains", className: "from-cyan-700 via-sky-400 to-lime-200" },
  ],
};

export function getDemoHotelWebsite(slug: string): HotelWebsiteContent | null {
  return slug === FURES_PREMIUM_DEMO.slug ? FURES_PREMIUM_DEMO : null;
}
