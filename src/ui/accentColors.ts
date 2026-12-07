// The accent of the interface – what is chosen, the head in the page tree, links, buttons, the focus
// ring – in a color of the user's choice (D-129, docs/DESIGN.md §2). Every choice is computed from a
// hue and a strength in the OKLCH space, at fixed brightness steps, so any hue keeps the contrast
// rules of contrast.test.ts in light and dark: the hue changes, the readability does not.
import { cobalt, palette } from "./tokens";

/** What one accent sets: its three tokens per mode and the scale for the component library. */
export interface AccentColors {
  light: { accent: string; accentText: string; accentSoft: string };
  dark: { accent: string; accentText: string; accentSoft: string };
  /** Ten shades for the component library: index 6 is the light accent, index 3 the dark one. */
  scale: readonly string[];
}

/**
 * The presets in the order they are offered: a ring of hues, then the quiet greys. No gold or amber
 * (docs/DESIGN.md §2, decision of 12.11.2026); a custom color can still be anything.
 */
export const ACCENT_PRESETS = [
  { id: "cobalt", hue: 266, chroma: 0.19 },
  { id: "indigo", hue: 280, chroma: 0.17 },
  { id: "violet", hue: 297, chroma: 0.17 },
  { id: "purple", hue: 318, chroma: 0.16 },
  { id: "fuchsia", hue: 340, chroma: 0.17 },
  { id: "rose", hue: 5, chroma: 0.16 },
  { id: "crimson", hue: 25, chroma: 0.17 },
  { id: "coral", hue: 42, chroma: 0.15 },
  { id: "olive", hue: 112, chroma: 0.11 },
  { id: "green", hue: 145, chroma: 0.14 },
  { id: "emerald", hue: 162, chroma: 0.13 },
  { id: "teal", hue: 188, chroma: 0.11 },
  { id: "cyan", hue: 212, chroma: 0.11 },
  { id: "sky", hue: 238, chroma: 0.13 },
  { id: "slate", hue: 256, chroma: 0.035 },
  { id: "graphite", hue: 0, chroma: 0 },
] as const;

export type AccentPresetId = (typeof ACCENT_PRESETS)[number]["id"];

export const DEFAULT_ACCENT: AccentPresetId = "cobalt";

/**
 * Relative luminance the generated colors are placed at (WCAG). Light: the accent as deep as the
 * original cobalt (white text on it, readable as text on every plane), its tint as light as the
 * original. Dark: a light accent with dark text, and a tint close to the planes of the night.
 */
const TARGET = {
  lightAccent: 0.085,
  lightSoft: 0.8,
  darkAccent: 0.4,
  darkText: 0.008,
  darkSoft: 0.018,
  scale: [0.86, 0.72, 0.56, 0.4, 0.27, 0.17, 0.085, 0.058, 0.038, 0.022],
} as const;

const HEX = /^#[0-9a-f]{6}$/;

export function isHexColor(value: string): boolean {
  return HEX.test(value.toLowerCase());
}

function toLinear(channel: number): number {
  return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
}

function fromLinear(channel: number): number {
  return channel <= 0.0031308 ? channel * 12.92 : 1.055 * channel ** (1 / 2.4) - 0.055;
}

function channelsOf(hex: string): [number, number, number] {
  return [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16) / 255) as [
    number,
    number,
    number,
  ];
}

/** WCAG relative luminance of a #rrggbb color. */
export function luminance(hex: string): number {
  const [r, g, b] = channelsOf(hex).map(toLinear) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio of two #rrggbb colors. */
export function contrast(a: string, b: string): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (light + 0.05) / (dark + 0.05);
}

/** OKLCH to linear sRGB (Björn Ottosson's published matrices); may lie outside 0…1. */
function oklchToLinear(l: number, c: number, h: number): [number, number, number] {
  const a = c * Math.cos((h * Math.PI) / 180);
  const b = c * Math.sin((h * Math.PI) / 180);
  const l_ = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m_ = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s_ = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_,
    -1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_,
    -0.0041960863 * l_ - 0.7034186147 * m_ + 1.707614701 * s_,
  ];
}

/** Hue (degrees) and chroma of a #rrggbb color, for turning a custom color into an accent. */
export function hueAndChroma(hex: string): { hue: number; chroma: number } {
  const [r, g, b] = channelsOf(hex).map(toLinear) as [number, number, number];
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const bb = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  const hue = (Math.atan2(bb, a) * 180) / Math.PI;
  return { hue: (hue + 360) % 360, chroma: Math.hypot(a, bb) };
}

const inGamut = (rgb: number[]) => rgb.every((v) => v >= -1e-4 && v <= 1 + 1e-4);

/** The color at lightness `l` with as much of `chroma` as the screen can show at that lightness. */
function toHex(l: number, chroma: number, hue: number): string {
  let low = 0;
  let high = chroma;
  if (!inGamut(oklchToLinear(l, chroma, hue))) {
    for (let step = 0; step < 24; step++) {
      const mid = (low + high) / 2;
      if (inGamut(oklchToLinear(l, mid, hue))) low = mid;
      else high = mid;
    }
    high = low;
  }
  const rgb = oklchToLinear(l, high, hue).map((v) =>
    Math.round(fromLinear(Math.min(1, Math.max(0, v))) * 255),
  );
  return `#${rgb.map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}

/** The color of this hue and chroma whose luminance comes closest to `target`. */
function atLuminance(target: number, chroma: number, hue: number): string {
  let low = 0;
  let high = 1;
  for (let step = 0; step < 32; step++) {
    const mid = (low + high) / 2;
    if (luminance(toHex(mid, chroma, hue)) < target) low = mid;
    else high = mid;
  }
  const below = toHex(low, chroma, hue);
  const above = toHex(high, chroma, hue);
  return Math.abs(luminance(below) - target) <= Math.abs(luminance(above) - target) ? below : above;
}

/** Builds the accent of any hue and chroma (chroma 0 gives a neutral grey). */
export function generateAccent(hue: number, chroma: number): AccentColors {
  const c = Math.min(0.22, Math.max(0, chroma));
  const light = atLuminance(TARGET.lightAccent, c, hue);
  // At night a little less strength, so the light accent does not glare on the dark planes.
  const dark = atLuminance(TARGET.darkAccent, c * 0.8, hue);
  return {
    light: {
      accent: light,
      accentText: "#ffffff",
      accentSoft: atLuminance(TARGET.lightSoft, c * 0.3, hue),
    },
    dark: {
      accent: dark,
      accentText: atLuminance(TARGET.darkText, c * 0.4, hue),
      accentSoft: atLuminance(TARGET.darkSoft, c * 0.35, hue),
    },
    // Filled buttons and switches take the very colors of links and selection (theme.ts).
    scale: TARGET.scale.map((target, at) =>
      at === 6 ? light : at === 3 ? dark : atLuminance(target, c, hue),
    ),
  };
}

/** The original cobalt stays exactly as the tokens define it, so the default look does not move. */
const COBALT: AccentColors = {
  light: {
    accent: palette.light.accent,
    accentText: palette.light.accentText,
    accentSoft: palette.light.accentSoft,
  },
  dark: {
    accent: palette.dark.accent,
    accentText: palette.dark.accentText,
    accentSoft: palette.dark.accentSoft,
  },
  scale: cobalt,
};

const cache = new Map<string, AccentColors>();

/** A preset id or a custom #rrggbb color; anything else (an old or broken value) is cobalt. */
export function accentColors(choice: string): AccentColors {
  const key = choice.toLowerCase();
  const known = cache.get(key);
  if (known) return known;
  let colors = COBALT;
  const preset = ACCENT_PRESETS.find((candidate) => candidate.id === key);
  if (preset && preset.id !== "cobalt") colors = generateAccent(preset.hue, preset.chroma);
  else if (!preset && isHexColor(key)) {
    const { hue, chroma } = hueAndChroma(key);
    colors = generateAccent(hue, chroma);
  }
  cache.set(key, colors);
  return colors;
}

export function isAccentChoice(value: string): boolean {
  return isHexColor(value) || ACCENT_PRESETS.some((preset) => preset.id === value);
}
