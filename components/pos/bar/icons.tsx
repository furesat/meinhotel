"use client";

// Icon system of the Bar POS terminal. Two sets, both fine-line stroke SVGs in
// currentColor so they inherit the gold/dim text tones:
//   PosIcon   — 24×24 UI glyphs (actions, payment methods, status)
//   DrinkIcon — 48×48 product glyphs (drinks & food) used as elegant
//               placeholders on the gradient product tiles instead of emoji.

import { cn } from "@/lib/utils";

type SvgProps = { className?: string };

function Svg24({ className, children }: SvgProps & { children: React.ReactNode }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      className={cn("h-[1.15em] w-[1.15em] shrink-0", className)}
    >
      {children}
    </svg>
  );
}

const UI_PATHS: Record<string, React.ReactNode> = {
  send: (
    <>
      <path d="M21 3 3 10.5l7.5 3L21 3Z" />
      <path d="M21 3 13.5 21l-3-7.5" />
    </>
  ),
  printer: (
    <>
      <path d="M6 9V4h12v5" />
      <path d="M6 17H4.5A2.5 2.5 0 0 1 2 14.5v-3A2.5 2.5 0 0 1 4.5 9h15A2.5 2.5 0 0 1 22 11.5v3a2.5 2.5 0 0 1-2.5 2.5H18" />
      <rect x="6" y="14" width="12" height="7" rx="1" />
    </>
  ),
  bell: (
    <>
      <path d="M4.5 17a7.5 7.5 0 0 1 15 0" />
      <path d="M12 9.5V8" />
      <circle cx="12" cy="6.6" r="1.2" />
      <path d="M3 19.5h18" />
    </>
  ),
  card: (
    <>
      <rect x="2.5" y="5.5" width="19" height="13.5" rx="2.2" />
      <path d="M2.5 10h19" />
      <path d="M6.5 15h4" />
    </>
  ),
  banknote: (
    <>
      <rect x="2.5" y="6.5" width="19" height="11.5" rx="2" />
      <circle cx="12" cy="12.2" r="2.7" />
      <path d="M6 12.2h.01M18 12.2h.01" />
    </>
  ),
  contactless: (
    <>
      <path d="M7.5 9.2c1.4 1.8 1.4 3.9 0 5.7" />
      <path d="M11.5 7c2.4 2.9 2.4 7.2 0 10" />
      <path d="M15.5 4.8c3.4 4 3.4 10.4 0 14.4" />
    </>
  ),
  multi: (
    <>
      <rect x="3" y="3" width="8" height="8" rx="2" />
      <rect x="13" y="3" width="8" height="8" rx="2" />
      <rect x="8" y="13" width="8" height="8" rx="2" />
    </>
  ),
  bolt: <path d="M13 2 5 13.2h5L8 22l8-11.2h-5L13 2Z" />,
  users: (
    <>
      <circle cx="9" cy="8" r="3.2" />
      <path d="M3.5 19.5a5.5 5.5 0 0 1 11 0" />
      <path d="M16 5.4a3.2 3.2 0 0 1 0 5.6M17.5 14.6a5.5 5.5 0 0 1 3 4.9" />
    </>
  ),
  user: (
    <>
      <circle cx="12" cy="8" r="3.4" />
      <path d="M5.5 20a6.5 6.5 0 0 1 13 0" />
    </>
  ),
  sliders: (
    <>
      <path d="M4 7h10M18 7h2M4 12h4M12 12h8M4 17h13M20.5 17h-.5" />
      <circle cx="16" cy="7" r="1.8" />
      <circle cx="10" cy="12" r="1.8" />
      <circle cx="19" cy="17" r="1.8" />
    </>
  ),
  undo: (
    <>
      <path d="M8.5 14 4 9.5 8.5 5" />
      <path d="M4 9.5h10a6 6 0 0 1 0 12h-3" />
    </>
  ),
  redo: (
    <>
      <path d="M15.5 14 20 9.5 15.5 5" />
      <path d="M20 9.5H10a6 6 0 0 0 0 12h3" />
    </>
  ),
  plus: <path d="M12 5v14M5 12h14" />,
  minus: <path d="M5 12h14" />,
  edit: (
    <>
      <path d="M14.5 4.5 19.5 9.5 8 21H3v-5L14.5 4.5Z" />
      <path d="m12 7 5 5" />
    </>
  ),
  map: (
    <>
      <path d="M9 4 3 6v14l6-2 6 2 6-2V4l-6 2-6-2Z" />
      <path d="M9 4v14M15 6v14" />
    </>
  ),
  grid: (
    <>
      <rect x="4" y="4" width="16" height="16" rx="1.5" />
      <path d="M4 9.3h16M4 14.6h16M9.3 4v16M14.6 4v16" />
    </>
  ),
  magnet: (
    <>
      <path d="M6 4v8a6 6 0 0 0 12 0V4" />
      <path d="M6 4h4v5H6M14 4h4v5h-4" />
    </>
  ),
  rotate: (
    <>
      <path d="M20 5v5h-5" />
      <path d="M20 10a8 8 0 1 0 2 5.3" />
    </>
  ),
  zoomIn: (
    <>
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.5-3.5M8 11h6M11 8v6" />
    </>
  ),
  zoomOut: (
    <>
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.5-3.5M8 11h6" />
    </>
  ),
  frame: (
    <>
      <path d="M4 9V5.5A1.5 1.5 0 0 1 5.5 4H9M15 4h3.5A1.5 1.5 0 0 1 20 5.5V9M20 15v3.5a1.5 1.5 0 0 1-1.5 1.5H15M9 20H5.5A1.5 1.5 0 0 1 4 18.5V15" />
      <rect x="9" y="9" width="6" height="6" rx="1" />
    </>
  ),
  lock: (
    <>
      <rect x="5" y="11" width="14" height="9" rx="2" />
      <path d="M8 11V8a4 4 0 0 1 8 0v3" />
    </>
  ),
  unlock: (
    <>
      <rect x="5" y="11" width="14" height="9" rx="2" />
      <path d="M8 11V8a4 4 0 0 1 7.8-1.2" />
    </>
  ),
  trash: (
    <>
      <path d="M4 7h16M9.5 7V4.5h5V7M6.5 7l1 13h9l1-13" />
      <path d="M10 11v5M14 11v5" />
    </>
  ),
  copy: (
    <>
      <rect x="8" y="8" width="12" height="12" rx="2" />
      <path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" />
    </>
  ),
  chair: (
    <>
      <path d="M7 11V4.5A1.5 1.5 0 0 1 8.5 3h7A1.5 1.5 0 0 1 17 4.5V11" />
      <path d="M5 14a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v2H5v-2ZM6.5 16v5M17.5 16v5" />
    </>
  ),
  wall: (
    <>
      <rect x="3" y="6" width="18" height="12" rx="1" />
      <path d="M3 12h18M9 6v6M15 12v6" />
    </>
  ),
  layers: (
    <>
      <path d="m12 3 9 5-9 5-9-5 9-5Z" />
      <path d="m3 13 9 5 9-5" />
    </>
  ),
  check: <path d="m4.5 12.5 5 5L20 6.5" />,
  pencil: (
    <>
      <path d="M14.5 4.5 19.5 9.5 8 21H3v-5L14.5 4.5Z" />
      <path d="m12 7 5 5" />
    </>
  ),
  percent: (
    <>
      <path d="M5 19 19 5" />
      <circle cx="7" cy="7" r="2.5" />
      <circle cx="17" cy="17" r="2.5" />
    </>
  ),
  dots: (
    <>
      <circle cx="5" cy="12" r="1.4" fill="currentColor" stroke="none" />
      <circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none" />
      <circle cx="19" cy="12" r="1.4" fill="currentColor" stroke="none" />
    </>
  ),
  note: (
    <>
      <path d="M5 3h9.5L19 7.5V21H5V3Z" />
      <path d="M14.5 3v4.5H19" />
      <path d="M8.5 12h7M8.5 16h4.5" />
    </>
  ),
  move: (
    <>
      <path d="M8 7 4 12l4 5M16 7l4 5-4 5" />
      <path d="M4 12h16" />
    </>
  ),
  merge: (
    <>
      <rect x="4" y="4" width="11" height="11" rx="2" />
      <rect x="9" y="9" width="11" height="11" rx="2" />
    </>
  ),
  split: (
    <>
      <path d="M7 3.5v5c0 3.5 5 3.5 5 7v5" />
      <path d="M17 3.5v5c0 3.5-5 3.5-5 7" />
    </>
  ),
  box: (
    <>
      <path d="M4 8l8-4 8 4v9l-8 4-8-4V8Z" />
      <path d="M4 8l8 4 8-4M12 12v9" />
    </>
  ),
  sync: (
    <>
      <path d="M20 6.5A8.5 8.5 0 0 0 5.2 4.2M4 2.5v4.7h4.7" />
      <path d="M4 17.5a8.5 8.5 0 0 0 14.8 2.3M20 21.5v-4.7h-4.7" />
    </>
  ),
  key: (
    <>
      <circle cx="7.5" cy="16.5" r="3.7" />
      <path d="M10.5 13.5 20 4M20 4v4M16.5 7.5 19 10" />
    </>
  ),
  receipt: (
    <>
      <path d="M6 3h12v18l-3-2-3 2-3-2-3 2V3Z" />
      <path d="M9 8h6M9 12h6" />
    </>
  ),
  chart: (
    <>
      <path d="M4.5 20V11M11 20V4.5M17.5 20v-6" />
      <path d="M2.5 20h19" />
    </>
  ),
  coins: (
    <>
      <ellipse cx="12" cy="6.5" rx="7.5" ry="3" />
      <path d="M4.5 6.5v5c0 1.7 3.3 3 7.5 3s7.5-1.3 7.5-3v-5" />
      <path d="M4.5 11.5v5c0 1.7 3.3 3 7.5 3s7.5-1.3 7.5-3v-5" />
    </>
  ),
  star: <path d="m12 3 2.6 5.6 6 .7-4.4 4.1 1.2 5.9L12 16.4l-5.4 2.9 1.2-5.9L3.4 9.3l6-.7L12 3Z" />,
  starFill: (
    <path
      d="m12 3 2.6 5.6 6 .7-4.4 4.1 1.2 5.9L12 16.4l-5.4 2.9 1.2-5.9L3.4 9.3l6-.7L12 3Z"
      fill="currentColor"
      stroke="none"
    />
  ),
  info: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 11v5M12 7.8h.01" />
    </>
  ),
  power: (
    <>
      <path d="M12 3v8" />
      <path d="M6.6 6.6a8 8 0 1 0 10.8 0" />
    </>
  ),
  barcode: <path d="M4 6v12M8 6v12M11 6v12M15 6v12M18 6v12M20.5 6v12" />,
  tablet: (
    <>
      <rect x="6" y="3" width="12" height="18" rx="2" />
      <path d="M12 17.8h.01" />
    </>
  ),
  download: (
    <>
      <path d="M12 4v10M7 10l5 5 5-5" />
      <path d="M5 20h14" />
    </>
  ),
  clock: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.5V12l3 2" />
    </>
  ),
  table: (
    <>
      <path d="M4 10h16M6 10V6a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v4M7 10v9M17 10v9M5 19h4M15 19h4" />
    </>
  ),
  bed: (
    <>
      <path d="M3 18v-7M3 15h18v3" />
      <path d="M5 11V9.5A1.5 1.5 0 0 1 6.5 8h3A1.5 1.5 0 0 1 11 9.5V11" />
      <path d="M3 11h18v4" />
    </>
  ),
  close: <path d="M6 6l12 12M18 6 6 18" />,
  chevronLeft: <path d="m14.5 5-7 7 7 7" />,
  glass: (
    <>
      <path d="M6 3h12l-1.2 8.5a4.8 4.8 0 0 1-9.6 0L6 3Z" />
      <path d="M12 16.5V21M8.5 21h7" />
    </>
  ),
  tag: (
    <>
      <path d="m3 11 8-8h10v10l-8 8-10-10Z" />
      <circle cx="16" cy="8" r="1.4" />
    </>
  ),
  list: (
    <>
      <path d="M8.5 6h12M8.5 12h12M8.5 18h12" />
      <circle cx="4" cy="6" r="1" fill="currentColor" stroke="none" />
      <circle cx="4" cy="12" r="1" fill="currentColor" stroke="none" />
      <circle cx="4" cy="18" r="1" fill="currentColor" stroke="none" />
    </>
  ),
  alert: (
    <>
      <path d="M12 3 2.5 20h19L12 3Z" />
      <path d="M12 10v4.5M12 17.5h.01" />
    </>
  ),
  sparkle: (
    <path d="M12 3c.8 4.2 2.5 6 6.8 6.8-4.3.9-6 2.6-6.8 6.9-.8-4.3-2.5-6-6.8-6.9C9.5 9 11.2 7.2 12 3Z" />
  ),
  portion: (
    <>
      <path d="M8 3h8l-1 9a3 3 0 0 1-6 0L8 3Z" />
      <path d="M12 15v6M9 21h6" />
    </>
  ),
};

export type PosIconName = keyof typeof UI_PATHS;

export function PosIcon({ name, className }: { name: string; className?: string }) {
  const node = UI_PATHS[name];
  if (!node) return null;
  return <Svg24 className={className}>{node}</Svg24>;
}

// ---- Product glyphs ---------------------------------------------------------

const DRINK_PATHS: Record<string, React.ReactNode> = {
  coupe: (
    <>
      <path d="M10 12h28c0 8.5-6.3 13.5-14 13.5S10 20.5 10 12Z" />
      <path d="M24 25.5V38M15 40.5h18" />
      <circle cx="20" cy="16" r="1.3" fill="currentColor" stroke="none" />
      <circle cx="25" cy="17.5" r="1.3" fill="currentColor" stroke="none" />
      <circle cx="29" cy="15" r="1.3" fill="currentColor" stroke="none" />
    </>
  ),
  martini: (
    <>
      <path d="M8 10h32L24 27 8 10Z" />
      <path d="M24 27v11M15 40.5h18" />
      <path d="m29 13 5-6" />
      <circle cx="28" cy="14.5" r="2" />
    </>
  ),
  rocks: (
    <>
      <path d="M13 11h22l-1.6 24a3.4 3.4 0 0 1-3.4 3.2H18a3.4 3.4 0 0 1-3.4-3.2L13 11Z" />
      <rect x="17.5" y="19" width="7" height="7" rx="1.5" transform="rotate(-8 21 22.5)" />
      <rect x="25" y="24" width="6" height="6" rx="1.5" transform="rotate(10 28 27)" />
      <path d="M16.5 14.5h5" />
    </>
  ),
  highball: (
    <>
      <path d="M15 8h18l-1.4 29a3.2 3.2 0 0 1-3.2 3H19.6a3.2 3.2 0 0 1-3.2-3L15 8Z" />
      <path d="m28.5 9.5 6-7" />
      <path d="M20 8.5c1.5-3.5 4.5-4.5 7-3.5-1.5 2.5-4.5 3.5-7 3.5Z" />
      <circle cx="21.5" cy="24" r="1.2" fill="currentColor" stroke="none" />
      <circle cx="26" cy="29" r="1.2" fill="currentColor" stroke="none" />
      <circle cx="23" cy="33.5" r="1.2" fill="currentColor" stroke="none" />
    </>
  ),
  spritz: (
    <>
      <path d="M14 7h20c.6 9.5-3.6 15.5-10 15.5S13.4 16.5 14 7Z" />
      <path d="M24 22.5V36M16 38.5h16" />
      <circle cx="31" cy="9" r="4.2" />
      <path d="M31 4.8v8.4" />
    </>
  ),
  wine: (
    <>
      <path d="M16 6h16c1 10.5-3 17-8 17s-9-6.5-8-17Z" />
      <path d="M24 23v13M16 38.5h16" />
      <path d="M17 13.5h14" />
    </>
  ),
  flute: (
    <>
      <path d="M19.5 5h9l-1 16c-.4 5.5-2.7 7.5-3.5 7.5s-3.1-2-3.5-7.5l-1-16Z" />
      <path d="M24 28.5V37M18.5 39.5h11" />
      <circle cx="24" cy="11" r="1.1" fill="currentColor" stroke="none" />
      <circle cx="22" cy="16" r="1" fill="currentColor" stroke="none" />
      <circle cx="26" cy="19.5" r="1" fill="currentColor" stroke="none" />
    </>
  ),
  beer: (
    <>
      <path d="M12 13h18v21a3.5 3.5 0 0 1-3.5 3.5h-11A3.5 3.5 0 0 1 12 34V13Z" />
      <path d="M30 17h3.5a4.5 4.5 0 0 1 4.5 4.5v4a4.5 4.5 0 0 1-4.5 4.5H30" />
      <path d="M12 13c-1-4 2.5-6.5 5-5 1-3 6-3 7 0 3-1.5 7 1 6 5" />
      <path d="M17 19v13M22.5 19v13" />
    </>
  ),
  bottle: (
    <>
      <path d="M20 4h8v6c0 3.5 4.5 4.5 4.5 10v17a3.5 3.5 0 0 1-3.5 3.5H19a3.5 3.5 0 0 1-3.5-3.5V20c0-5.5 4.5-6.5 4.5-10V4Z" />
      <path d="M15.5 26h17M15.5 32h17" />
    </>
  ),
  coffee: (
    <>
      <path d="M11 17h22v9a11 11 0 0 1-22 0v-9Z" />
      <path d="M33 19h3a4.5 4.5 0 0 1 0 9h-3.5" />
      <path d="M10 41h25" />
      <path d="M18 6c-2 3 2 4.5 0 7.5M26 6c-2 3 2 4.5 0 7.5" />
    </>
  ),
  dessert: (
    <>
      <path d="M9 36 29 12c7 4.8 10.4 11.7 10.4 24H9Z" />
      <path d="m14.5 29.5 19.5.5" />
      <circle cx="29" cy="9" r="2.4" />
    </>
  ),
  sandwich: (
    <>
      <path d="M6 29 24 13l18 16H6Z" />
      <path d="m11.5 29 12.5-11 12.5 11" />
      <path d="M6 34h36" />
      <path d="M24 13V6.5" />
      <circle cx="24" cy="5.5" r="1.3" fill="currentColor" stroke="none" />
    </>
  ),
  bowl: (
    <>
      <path d="M8 22h32c0 10-7.2 16.5-16 16.5S8 32 8 22Z" />
      <circle cx="16" cy="17.5" r="2" />
      <circle cx="23" cy="15.5" r="2" />
      <circle cx="30" cy="17.5" r="2" />
    </>
  ),
  cheese: (
    <>
      <path d="M7 33 26 14c8 2 15 8 15 19H7Z" />
      <circle cx="20" cy="27" r="2.2" />
      <circle cx="30" cy="24" r="1.7" />
      <circle cx="27" cy="30" r="1.4" />
    </>
  ),
  water: (
    <>
      <path d="M19 4h10v5H19V4Z" />
      <path d="M18 9h12c2 6 2.5 9.5 2.5 13.5V39a3.5 3.5 0 0 1-3.5 3.5H19a3.5 3.5 0 0 1-3.5-3.5V22.5C15.5 18.5 16 15 18 9Z" />
      <path d="M15.5 25h17M15.5 31h17" />
    </>
  ),
  balloon: (
    <>
      <path d="M13 8h22c1.2 3 2 5.5 2 8.5C37 24 31.2 29 24 29S11 24 11 16.5c0-3 .8-5.5 2-8.5Z" />
      <path d="M24 29v7.5M16.5 39.5h15" />
      <circle cx="20" cy="15" r="1.5" />
      <path d="M27 13.5c1.5.5 2.5 1.5 3 3" />
    </>
  ),
  teacup: (
    <>
      <path d="M13 15h18v7a9 9 0 0 1-18 0v-7Z" />
      <path d="M31 17h2.5a3.8 3.8 0 0 1 0 7.6H31" />
      <path d="M11 36h22" />
      <path d="M19 6c-1.5 2.5 1.5 3.5 0 6M25 6c-1.5 2.5 1.5 3.5 0 6" />
    </>
  ),
  receipt: (
    <>
      <path d="M13 6h22v33l-4.4-3-4.4 3-4.4-3-4.4 3-4.4-3V6Z" />
      <path d="M18 14h12M18 20h12M18 26h7" />
    </>
  ),
};

export type DrinkIconName = keyof typeof DRINK_PATHS;

export function isDrinkIcon(name: string): boolean {
  return name in DRINK_PATHS;
}

export function DrinkIcon({ name, className }: { name: string; className?: string }) {
  const node = DRINK_PATHS[name] ?? DRINK_PATHS.martini;
  return (
    <svg
      viewBox="0 0 48 48"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.1"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      className={cn("h-12 w-12", className)}
    >
      {node}
    </svg>
  );
}
