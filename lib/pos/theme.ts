import type { CSSProperties } from "react";

export type Rgb = { r: number; g: number; b: number };
export type PosThemeMode = "dark";
export type PosThemePresetId =
  | "luxury-gold"
  | "corporate-silver"
  | "ocean-blue"
  | "emerald-hotel"
  | "burgundy-lounge"
  | "copper-night"
  | "midnight-purple"
  | "minimal-mono"
  | "custom";

export type PosThemeConfig = {
  preset: PosThemePresetId;
  customAccent: string;
  mode: PosThemeMode;
  version: 1;
  updatedAt?: string;
};

export type PosThemePreset = {
  id: Exclude<PosThemePresetId, "custom">;
  name: string;
  accent: string;
  feeling: string;
};

export const POS_THEME_VERSION = 1;
export const DEFAULT_POS_THEME: PosThemeConfig = {
  preset: "luxury-gold",
  customAccent: "#D6A852",
  mode: "dark",
  version: POS_THEME_VERSION,
};

export const POS_THEME_PRESETS: PosThemePreset[] = [
  { id: "luxury-gold", name: "Luxury Gold", accent: "#D6A852", feeling: "classic luxury hotel bar" },
  { id: "corporate-silver", name: "Corporate Silver", accent: "#BFC5CC", feeling: "corporate black and silver" },
  { id: "ocean-blue", name: "Ocean Blue", accent: "#3B82F6", feeling: "modern coastal hotel" },
  { id: "emerald-hotel", name: "Emerald Hotel", accent: "#10B981", feeling: "calm premium hospitality" },
  { id: "burgundy-lounge", name: "Burgundy Lounge", accent: "#8B1E3F", feeling: "wine bar and lounge" },
  { id: "copper-night", name: "Copper Night", accent: "#B87333", feeling: "warm premium restaurant" },
  { id: "midnight-purple", name: "Midnight Purple", accent: "#7C3AED", feeling: "boutique luxury" },
  { id: "minimal-mono", name: "Minimal Mono", accent: "#E5E7EB", feeling: "black and white executive" },
];

export function normalizeHex(input: string): string | null {
  const raw = input.trim().replace(/^#/, "");
  if (/^[0-9a-fA-F]{3}$/.test(raw)) return `#${raw.split("").map((c) => c + c).join("").toUpperCase()}`;
  if (/^[0-9a-fA-F]{6}$/.test(raw)) return `#${raw.toUpperCase()}`;
  return null;
}

export function hexToRgb(hex: string): Rgb | null {
  const normalized = normalizeHex(hex);
  if (!normalized) return null;
  const value = normalized.slice(1);
  return { r: parseInt(value.slice(0, 2), 16), g: parseInt(value.slice(2, 4), 16), b: parseInt(value.slice(4, 6), 16) };
}

export function rgbToHex({ r, g, b }: Rgb): string {
  return `#${[r, g, b].map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, "0")).join("").toUpperCase()}`;
}

export function relativeLuminance(color: Rgb): number {
  const channel = (value: number) => {
    const v = value / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(color.r) + 0.7152 * channel(color.g) + 0.0722 * channel(color.b);
}

export function contrastRatio(a: Rgb, b: Rgb): number {
  const l1 = relativeLuminance(a);
  const l2 = relativeLuminance(b);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

export function mixColors(a: Rgb, b: Rgb, weight = 0.5): Rgb {
  const w = Math.max(0, Math.min(1, weight));
  return { r: a.r * (1 - w) + b.r * w, g: a.g * (1 - w) + b.g * w, b: a.b * (1 - w) + b.b * w };
}

export const lighten = (color: Rgb, amount: number) => mixColors(color, { r: 255, g: 255, b: 255 }, amount);
export const darken = (color: Rgb, amount: number) => mixColors(color, { r: 0, g: 0, b: 0 }, amount);

function rgbToHsl({ r, g, b }: Rgb): { h: number; s: number; l: number } {
  const nr = r / 255, ng = g / 255, nb = b / 255;
  const max = Math.max(nr, ng, nb), min = Math.min(nr, ng, nb);
  let h = 0, s = 0;
  const l = (max + min) / 2;
  const d = max - min;
  if (d !== 0) {
    s = d / (1 - Math.abs(2 * l - 1));
    h = max === nr ? ((ng - nb) / d) % 6 : max === ng ? (nb - nr) / d + 2 : (nr - ng) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return { h, s, l };
}

function hslToRgb({ h, s, l }: { h: number; s: number; l: number }): Rgb {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  const [rr, gg, bb] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return { r: (rr + m) * 255, g: (gg + m) * 255, b: (bb + m) * 255 };
}

export function clampSaturation(color: Rgb, maxSaturation = 0.55): Rgb {
  const hsl = rgbToHsl(color);
  return hslToRgb({ ...hsl, s: Math.min(hsl.s, maxSaturation), l: Math.max(0.34, Math.min(0.72, hsl.l)) });
}

export function getReadableTextColor(bg: Rgb): string {
  const dark = { r: 24, g: 16, b: 6 };
  const light = { r: 255, g: 248, b: 232 };
  return contrastRatio(bg, dark) >= contrastRatio(bg, light) ? rgbToHex(dark) : rgbToHex(light);
}

function rgba(color: Rgb, alpha: number): string {
  return `rgba(${Math.round(color.r)}, ${Math.round(color.g)}, ${Math.round(color.b)}, ${alpha})`;
}

function lightSurface(accent: Rgb, base: Rgb, weight: number): string {
  return rgbToHex(mixColors(base, accent, weight));
}

export function generateSafePosTheme(baseAccentHex: string, mode: PosThemeMode = "dark"): Record<string, string> {
  void mode;
  const raw = hexToRgb(baseAccentHex) ?? hexToRgb(DEFAULT_POS_THEME.customAccent)!;
  const restrained = clampSaturation(raw);
  const lum = relativeLuminance(restrained);
  let accent = lum > 0.68 ? darken(restrained, 0.22) : lum < 0.12 ? lighten(restrained, 0.34) : restrained;
  for (let i = 0; i < 6 && contrastRatio(accent, { r: 24, g: 16, b: 6 }) < 4.5; i += 1) accent = lighten(accent, 0.08);
  const strong = relativeLuminance(accent) > 0.58 ? lighten(accent, 0.08) : lighten(accent, 0.28);
  let button = relativeLuminance(accent) > 0.62 ? darken(accent, 0.28) : relativeLuminance(accent) < 0.2 ? lighten(accent, 0.25) : accent;
  const darkText = { r: 24, g: 16, b: 6 };
  const lightText = { r: 255, g: 248, b: 232 };
  const pureBlack = { r: 0, g: 0, b: 0 };
  const pureWhite = { r: 255, g: 255, b: 255 };
  const readableButtonText = (bg: Rgb) => [darkText, lightText, pureBlack, pureWhite]
    .map((text) => ({ text, ratio: contrastRatio(bg, text) }))
    .sort((a, b) => b.ratio - a.ratio)[0]!;
  let buttonTextChoice = readableButtonText(button);
  for (let i = 0; i < 8 && buttonTextChoice.ratio < 4.5; i += 1) {
    button = relativeLuminance(button) > 0.5 ? darken(button, 0.08) : lighten(button, 0.08);
    buttonTextChoice = readableButtonText(button);
  }
  const buttonText = rgbToHex(buttonTextChoice.text);

  return {
    "--pos-accent": rgbToHex(accent),
    "--pos-accent-soft": rgba(accent, 0.15),
    "--pos-accent-strong": rgbToHex(strong),
    "--pos-accent-muted": rgbToHex(mixColors(accent, { r: 168, g: 157, b: 140 }, 0.55)),
    "--pos-accent-glow": rgba(accent, 0.22),
    "--pos-accent-border": rgba(accent, 0.44),
    "--pos-accent-bg": rgba(accent, 0.105),
    "--pos-accent-text": rgbToHex(strong),
    "--pos-bg": "#070503",
    "--pos-bg-subtle": "#0B0806",
    "--pos-bg2": "#0B0806",
    "--pos-panel": "#100D09",
    "--pos-panel-elevated": "#14100B",
    "--pos-panel-glass": "rgba(22, 17, 12, 0.55)",
    "--pos-panel2": "#14100B",
    "--pos-card": "#1A1510",
    "--pos-card2": "#201914",
    "--pos-glass": "rgba(22, 17, 12, 0.55)",
    "--pos-border": rgba(accent, 0.16),
    "--pos-border-strong": rgba(accent, 0.42),
    "--pos-border-active": rgba(accent, 0.75),
    "--pos-text-primary": "#F5EFE3",
    "--pos-text-secondary": "#A89D8C",
    "--pos-text-muted": "#776B57",
    "--pos-text": "#F5EFE3",
    "--pos-text-dim": "#A89D8C",
    "--pos-text-faint": "#776B57",
    "--pos-success": "#39B67A",
    "--pos-warning": "#E5A93D",
    "--pos-danger": "#E0776A",
    "--pos-green": "#39B67A",
    "--pos-green-soft": "rgba(57, 182, 122, 0.14)",
    "--pos-amber": "#E5A93D",
    "--pos-amber-soft": "rgba(229, 169, 61, 0.15)",
    "--pos-red": "#E0776A",
    "--pos-red-deep": "#7B241F",
    "--pos-red-soft": "rgba(224, 119, 106, 0.12)",
    "--pos-purple": "#A98FE3",
    "--pos-purple-soft": "rgba(169, 143, 227, 0.16)",
    "--pos-receipt-bg": "#F8F3E6",
    "--pos-primary-button-solid": rgbToHex(button),
    "--pos-primary-button-bg": `linear-gradient(180deg, ${rgbToHex(lighten(button, 0.2))} 0%, ${rgbToHex(button)} 58%, ${rgbToHex(darken(button, 0.18))} 100%)`,
    "--pos-primary-button-text": buttonText,
    "--pos-focus-ring": rgba(accent, 0.28),
    "--pos-active-bg": `linear-gradient(90deg, ${rgba(accent, 0.22)} 0%, ${rgba(accent, 0.08)} 100%)`,
    "--pos-active-shadow": `inset 0 1px 0 ${rgba(strong, 0.18)}, 0 0 24px ${rgba(accent, 0.18)}`,
    "--pos-chart-bar": `linear-gradient(180deg, ${rgbToHex(strong)} 0%, ${rgbToHex(accent)} 100%)`,
    "--pos-gold": rgbToHex(accent),
    "--pos-gold-strong": rgbToHex(strong),
    "--pos-gold-soft": rgba(accent, 0.15),
    "--pos-gold-softer": rgba(accent, 0.07),
    "--pos-card-surface": `linear-gradient(180deg, ${rgba(accent, 0.05)} 0%, ${rgba(accent, 0.015)} 22%, transparent 55%), linear-gradient(180deg, #17120d 0%, #100c08 100%)`,
    "--pos-card-shadow": `inset 0 1px 0 ${rgba(strong, 0.09)}, 0 14px 38px rgba(0, 0, 0, 0.5)`,
    "--pos-card-shadow-glow": `inset 0 1px 0 ${rgba(strong, 0.14)}, 0 0 0 1px ${rgba(accent, 0.14)}, 0 18px 48px rgba(0,0,0,0.6), 0 0 34px ${rgba(accent, 0.06)}`,
    "--pos-glyph": `radial-gradient(130% 110% at 30% 12%, ${rgba(accent, 0.24)}, transparent 55%), radial-gradient(120% 130% at 78% 95%, ${rgba(darken(accent, 0.26), 0.18)}, transparent 60%), linear-gradient(180deg, #221a11 0%, #120d08 100%)`,
    "--pos-light-bg": lightSurface(accent, { r: 242, g: 238, b: 229 }, 0.055),
    "--pos-light-bg-subtle": lightSurface(accent, { r: 232, g: 225, b: 212 }, 0.085),
    "--pos-light-panel": lightSurface(accent, { r: 252, g: 250, b: 245 }, 0.026),
    "--pos-light-panel-elevated": lightSurface(accent, { r: 255, g: 255, b: 252 }, 0.018),
    "--pos-light-panel-glass": rgba(mixColors({ r: 255, g: 255, b: 255 }, accent, 0.03), 0.78),
    "--pos-light-card": lightSurface(accent, { r: 248, g: 244, b: 235 }, 0.05),
    "--pos-light-card2": lightSurface(accent, { r: 235, g: 228, b: 215 }, 0.075),
    "--pos-light-border": rgba(accent, 0.25),
    "--pos-light-border-strong": rgba(accent, 0.52),
    "--pos-light-text-primary": "#211A12",
    "--pos-light-text-secondary": "#5F5547",
    "--pos-light-text-muted": "#948571",
    "--pos-light-accent": rgbToHex(relativeLuminance(accent) > 0.55 ? darken(accent, 0.20) : accent),
    "--pos-light-accent-bg": rgba(accent, 0.17),
    "--pos-light-accent-soft": rgba(accent, 0.20),
    "--pos-light-accent-strong": rgbToHex(relativeLuminance(strong) > 0.62 ? darken(strong, 0.22) : strong),
    "--pos-light-accent-border": rgba(accent, 0.62),
    "--pos-light-accent-glow": rgba(accent, 0.28),
    "--pos-light-primary-button-solid": rgbToHex(button),
    "--pos-light-primary-button-bg": `linear-gradient(180deg, ${rgbToHex(lighten(button, 0.22))} 0%, ${rgbToHex(button)} 56%, ${rgbToHex(darken(button, 0.20))} 100%)`,
    "--pos-light-primary-button-text": buttonText,
    "--pos-light-focus-ring": rgba(accent, 0.30),
    "--pos-light-receipt-bg": lightSurface(accent, { r: 255, g: 251, b: 238 }, 0.025),
    "--pos-light-card-surface": `linear-gradient(180deg, rgba(255,255,255,0.92) 0%, ${rgba(accent, 0.055)} 38%, ${lightSurface(accent, { r: 247, g: 242, b: 232 }, 0.052)} 100%)`,
    "--pos-light-glyph": `radial-gradient(120% 110% at 28% 8%, ${rgba(accent, 0.25)}, transparent 58%), radial-gradient(90% 100% at 85% 100%, rgba(255,255,255,0.7), transparent 60%), linear-gradient(180deg, ${lightSurface(accent, { r: 254, g: 251, b: 244 }, 0.035)} 0%, ${lightSurface(accent, { r: 232, g: 224, b: 210 }, 0.075)} 100%)`,
    "--pos-light-card-shadow": `inset 0 1px 0 rgba(255,255,255,0.95), 0 1px 0 rgba(255,255,255,0.65), 0 12px 30px ${rgba(darken(accent, 0.32), 0.16)}, 0 2px 8px rgba(36,28,18,0.05)`,
    "--pos-light-card-shadow-glow": `inset 0 1px 0 rgba(255,255,255,0.98), 0 0 0 1px ${rgba(accent, 0.22)}, 0 16px 40px ${rgba(accent, 0.18)}, 0 4px 12px rgba(36,28,18,0.06)`,
    "--pos-light-active-bg": `linear-gradient(135deg, ${rgba(accent, 0.22)} 0%, ${rgba(accent, 0.105)} 48%, rgba(255,255,255,0.72) 100%)`,
    "--pos-light-active-shadow": `inset 0 1px 0 rgba(255,255,255,0.86), 0 0 0 1px ${rgba(accent, 0.14)}, 0 10px 28px ${rgba(accent, 0.22)}`,
    "--pos-light-chart-bar": `linear-gradient(180deg, ${rgbToHex(lighten(strong, 0.10))} 0%, ${rgbToHex(accent)} 100%)`,
  } satisfies Record<string, string>;
}

export function posThemeStyle(config: PosThemeConfig): CSSProperties {
  const accent = config.preset === "custom" ? config.customAccent : POS_THEME_PRESETS.find((p) => p.id === config.preset)?.accent ?? config.customAccent;
  return generateSafePosTheme(accent, config.mode) as CSSProperties;
}

export function parsePosThemeConfig(value: unknown): PosThemeConfig {
  const settings = value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  const raw = settings.posTheme && typeof settings.posTheme === "object" && !Array.isArray(settings.posTheme) ? (settings.posTheme as Record<string, unknown>) : settings;
  const preset = typeof raw.preset === "string" && [...POS_THEME_PRESETS.map((p) => p.id), "custom"].includes(raw.preset) ? (raw.preset as PosThemePresetId) : DEFAULT_POS_THEME.preset;
  const normalized = normalizeHex(typeof raw.customAccent === "string" ? raw.customAccent : DEFAULT_POS_THEME.customAccent) ?? DEFAULT_POS_THEME.customAccent;
  return { preset, customAccent: normalized, mode: "dark", version: POS_THEME_VERSION, updatedAt: typeof raw.updatedAt === "string" ? raw.updatedAt : undefined };
}
