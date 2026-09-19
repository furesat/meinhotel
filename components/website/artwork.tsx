// Designed stand-in for photography a hotel has not uploaded yet.
//
// An empty <img> frame makes a premium site look broken, and inventing an image
// URL would put an unverified third-party file on a hotel's production page. So
// an empty slot renders a generated Alpine scene instead: layered ridges, a low
// sun and drifting mist, drawn from the TENANT's own brand colours, deterministic
// for a given seed so the same slot always looks the same and a grid of slots
// never repeats. The moment a real photo is uploaded it replaces this entirely.
//
// Pure SVG: no network request, a few hundred bytes, and it scales to any frame.

export type ArtworkScene = "peak" | "valley" | "forest" | "water" | "interior" | "table" | "snow";

/** Deterministic PRNG (mulberry32) — the same seed always draws the same scene. */
function rng(seed: number): () => number {
  let state = (seed >>> 0) + 0x6d2b79f5;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Text → a stable numeric seed, so a room name always draws the same scene. */
export function seedFrom(value: string | number | null | undefined): number {
  if (typeof value === "number") return Math.abs(Math.trunc(value));
  let hash = 2166136261;
  for (const char of String(value ?? "")) {
    hash ^= char.charCodeAt(0);
    hash = Math.imul(hash, 16777619);
  }
  return Math.abs(hash);
}

type SceneRecipe = {
  /** Height of each ridge line, as a fraction of the frame, back to front. */
  ridges: number[];
  /** Vertical position of the light source, 0 = top. */
  sun: number | null;
  mist: boolean;
  /** A still water line at this height, or null. */
  water: number | null;
  /** Warm interior glow instead of an open sky. */
  warm: boolean;
};

const SCENES: Record<ArtworkScene, SceneRecipe> = {
  peak: { ridges: [0.46, 0.58, 0.72], sun: 0.3, mist: true, water: null, warm: false },
  valley: { ridges: [0.4, 0.55, 0.68, 0.84], sun: 0.36, mist: true, water: null, warm: false },
  forest: { ridges: [0.5, 0.62, 0.78], sun: 0.24, mist: false, water: null, warm: false },
  water: { ridges: [0.38, 0.5], sun: 0.28, mist: false, water: 0.62, warm: false },
  interior: { ridges: [], sun: 0.34, mist: false, water: null, warm: true },
  table: { ridges: [], sun: 0.42, mist: false, water: null, warm: true },
  snow: { ridges: [0.44, 0.56, 0.7], sun: 0.22, mist: true, water: null, warm: false },
};

/** One ridge as an SVG polygon: a jagged skyline that fills to the bottom. */
function ridgePath(random: () => number, baseline: number, jag: number): string {
  const points: string[] = ["0,100"];
  let x = 0;
  let y = baseline * 100;
  points.push(`0,${y.toFixed(1)}`);
  while (x < 100) {
    x += 8 + random() * 16;
    y = Math.min(96, Math.max(6, y + (random() - 0.5) * jag));
    points.push(`${Math.min(100, x).toFixed(1)},${y.toFixed(1)}`);
  }
  points.push("100,100");
  return points.join(" ");
}

export function AlpineArtwork({
  seed = 0,
  scene = "peak",
  className = "",
}: {
  seed?: number;
  scene?: ArtworkScene;
  className?: string;
}) {
  const recipe = SCENES[scene] ?? SCENES.peak;
  const random = rng(seed || 1);
  const sunX = 18 + random() * 64;
  const gradientId = `w-art-sky-${scene}-${seed}`;
  const glowId = `w-art-glow-${scene}-${seed}`;

  return (
    <svg
      aria-hidden
      focusable="false"
      viewBox="0 0 100 100"
      preserveAspectRatio="xMidYMid slice"
      className={`h-full w-full ${className}`}
    >
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={recipe.warm ? "var(--w-wood)" : "var(--w-primary)"} />
          <stop offset="100%" stopColor={recipe.warm ? "var(--w-primary)" : "var(--w-forest)"} />
        </linearGradient>
        <radialGradient id={glowId} cx={`${sunX}%`} cy={`${(recipe.sun ?? 0.3) * 100}%`} r="70%">
          <stop offset="0%" stopColor="var(--w-accent)" stopOpacity="0.55" />
          <stop offset="55%" stopColor="var(--w-accent)" stopOpacity="0.12" />
          <stop offset="100%" stopColor="var(--w-accent)" stopOpacity="0" />
        </radialGradient>
      </defs>

      <rect width="100" height="100" fill={`url(#${gradientId})`} />
      <rect width="100" height="100" fill={`url(#${glowId})`} />

      {recipe.sun !== null ? (
        <circle cx={sunX} cy={recipe.sun * 100} r={recipe.warm ? 3 : 5} fill="var(--w-accent)" fillOpacity="0.5" />
      ) : null}

      {recipe.mist
        ? [0.52, 0.64, 0.75].map((y, index) => (
            <rect
              key={y}
              x="-10"
              y={y * 100}
              width="120"
              height={1.4 + index * 0.6}
              fill="#ffffff"
              fillOpacity={0.07 - index * 0.015}
            />
          ))
        : null}

      {recipe.ridges.map((baseline, index) => (
        <polygon
          key={`${baseline}-${index}`}
          points={ridgePath(random, baseline, scene === "forest" ? 26 : 16)}
          fill="#000000"
          fillOpacity={0.12 + index * 0.13}
        />
      ))}

      {recipe.water !== null ? (
        <>
          <rect x="0" y={recipe.water * 100} width="100" height={100 - recipe.water * 100} fill="#000000" fillOpacity="0.28" />
          {[0.04, 0.12, 0.22].map((offset) => (
            <rect
              key={offset}
              x="0"
              y={(recipe.water ?? 0) * 100 + offset * 100}
              width="100"
              height="0.5"
              fill="#ffffff"
              fillOpacity="0.1"
            />
          ))}
        </>
      ) : null}

      {recipe.warm ? (
        <rect x="0" y="62" width="100" height="38" fill="#000000" fillOpacity="0.3" />
      ) : null}

      {/* Vignette: keeps overlaid text legible in every frame. */}
      <rect width="100" height="100" fill="#000000" fillOpacity="0.1" />
    </svg>
  );
}
