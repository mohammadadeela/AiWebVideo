import type { World } from './types.js';

/**
 * Four backgrounds from one brand palette. A video whose scenes each use an unrelated color looks assembled, not
 * designed, so every background, glow and highlight is derived by rule from the site's own two strongest colors.
 */

export interface Rgb { r: number; g: number; b: number }
export interface Hsl { h: number; s: number; l: number }

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

export function parseColor(input: string): Rgb | null {
  const text = input.trim().toLowerCase();
  const hex = /^#([0-9a-f]{3,8})$/.exec(text);
  if (hex) {
    const h = hex[1];
    if (h.length === 3 || h.length === 4) return { r: parseInt(h[0] + h[0], 16), g: parseInt(h[1] + h[1], 16), b: parseInt(h[2] + h[2], 16) };
    if (h.length === 6 || h.length === 8) return { r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16) };
    return null;
  }
  const rgb = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:[\s,/]+([\d.]+%?))?\s*\)$/.exec(text);
  if (rgb) {
    const alpha = rgb[4] === undefined ? 1 : rgb[4].endsWith('%') ? parseFloat(rgb[4]) / 100 : parseFloat(rgb[4]);
    if (alpha < 0.5) return null;
    return { r: Math.round(+rgb[1]), g: Math.round(+rgb[2]), b: Math.round(+rgb[3]) };
  }
  return null;
}

export function toHex({ r, g, b }: Rgb): string {
  const part = (v: number) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0');
  return `#${part(r)}${part(g)}${part(b)}`;
}

export function toHsl({ r, g, b }: Rgb): Hsl {
  const R = r / 255, G = g / 255, B = b / 255;
  const max = Math.max(R, G, B), min = Math.min(R, G, B);
  const l = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l };
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === R ? (G - B) / d + (G < B ? 6 : 0) : max === G ? (B - R) / d + 2 : (R - G) / d + 4;
  return { h: h * 60, s, l };
}

export function fromHsl({ h, s, l }: Hsl): Rgb {
  const hue = (((h % 360) + 360) % 360) / 360;
  const sat = clamp01(s), lig = clamp01(l);
  if (sat === 0) return { r: lig * 255, g: lig * 255, b: lig * 255 };
  const q = lig < 0.5 ? lig * (1 + sat) : lig + sat - lig * sat;
  const p = 2 * lig - q;
  const channel = (t: number) => {
    const x = t < 0 ? t + 1 : t > 1 ? t - 1 : t;
    if (x < 1 / 6) return p + (q - p) * 6 * x;
    if (x < 1 / 2) return q;
    if (x < 2 / 3) return p + (q - p) * (2 / 3 - x) * 6;
    return p;
  };
  return { r: channel(hue + 1 / 3) * 255, g: channel(hue) * 255, b: channel(hue - 1 / 3) * 255 };
}

export function mix(a: string, b: string, amount: number): string {
  const A = parseColor(a) ?? { r: 255, g: 255, b: 255 };
  const B = parseColor(b) ?? { r: 0, g: 0, b: 0 };
  const t = clamp01(amount);
  return toHex({ r: A.r + (B.r - A.r) * t, g: A.g + (B.g - A.g) * t, b: A.b + (B.b - A.b) * t });
}

export function luminance(color: string): number {
  const c = parseColor(color) ?? { r: 0, g: 0, b: 0 };
  const lin = (v: number) => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b);
}

export function contrast(a: string, b: string): number {
  const la = luminance(a), lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

const hueDistance = (a: number, b: number) => { const d = Math.abs(a - b) % 360; return d > 180 ? 360 - d : d; };

/** Used only when a site shows no color at all (a black and white brand): a warm, quiet pair. */
export const NEUTRAL_BRAND = { primary: '#c8553d', secondary: '#2f6f6d' };

/**
 * The site's two strongest colors. Candidates arrive strongest first (buttons and links before decoration);
 * grays, near-whites and near-blacks are not brand colors.
 */
export function pickBrandColors(candidates: string[]): { primary: string; secondary: string } {
  const colorful = candidates
    .map((value) => ({ value, rgb: parseColor(value) }))
    .filter((item): item is { value: string; rgb: Rgb } => item.rgb !== null)
    .map((item) => ({ hex: toHex(item.rgb), hsl: toHsl(item.rgb) }))
    .filter((item) => item.hsl.s >= 0.22 && item.hsl.l >= 0.16 && item.hsl.l <= 0.82);
  if (colorful.length === 0) return { ...NEUTRAL_BRAND };
  const primary = colorful[0];
  const other = colorful.find((item) => hueDistance(item.hsl.h, primary.hsl.h) >= 35);
  const secondary = other
    ? other.hex
    : toHex(fromHsl({ h: primary.hsl.h + 165, s: Math.min(0.42, primary.hsl.s * 0.7), l: 0.42 }));
  return { primary: primary.hex, secondary };
}

/** A highlight must be visible on both light and dark worlds: keep the brand hue, pull lightness into the middle. */
export function accentOf(primary: string): string {
  const hsl = toHsl(parseColor(primary) ?? { r: 200, g: 80, b: 60 });
  return toHex(fromHsl({ h: hsl.h, s: Math.max(0.55, hsl.s), l: Math.min(0.58, Math.max(0.46, hsl.l)) }));
}

export function buildWorlds(primary: string, secondary: string): World[] {
  const p = toHsl(parseColor(primary) ?? { r: 200, g: 80, b: 60 });
  const accent = accentOf(primary);
  const tint = toHex(fromHsl({ h: p.h, s: Math.min(0.9, p.s + 0.1), l: 0.78 }));
  const warmWhite = '#fbf7f1';
  const darkInk = toHex(fromHsl({ h: p.h, s: Math.min(0.45, p.s), l: 0.1 }));
  const dark = (hueShift: number, l: number) => toHex(fromHsl({ h: p.h + hueShift, s: Math.min(0.55, Math.max(0.3, p.s * 0.75)), l }));
  return [
    {
      id: 'cream', mode: 'light', from: mix(warmWhite, primary, 0.03), to: mix(warmWhite, primary, 0.13), ink: darkInk, accent,
      glows: [
        { color: secondary, opacity: 0.22, x: 0.82, y: 0.18, size: 0.5 },
        { color: tint, opacity: 0.5, x: 0.12, y: 0.86, size: 0.46 },
        { color: '#ffffff', opacity: 0.7, x: 0.46, y: 0.4, size: 0.4 },
      ],
    },
    {
      id: 'blush', mode: 'light', from: mix('#ffffff', primary, 0.08), to: mix('#ffffff', primary, 0.2), ink: darkInk, accent,
      glows: [
        { color: tint, opacity: 0.5, x: 0.16, y: 0.2, size: 0.48 },
        { color: secondary, opacity: 0.2, x: 0.88, y: 0.82, size: 0.5 },
        { color: '#ffffff', opacity: 0.65, x: 0.6, y: 0.3, size: 0.38 },
      ],
    },
    {
      id: 'deep', mode: 'dark', from: dark(0, 0.14), to: dark(-6, 0.05), ink: '#ffffff', accent,
      glows: [
        { color: primary, opacity: 0.42, x: 0.84, y: 0.14, size: 0.52 },
        { color: secondary, opacity: 0.2, x: 0.1, y: 0.9, size: 0.5 },
        { color: tint, opacity: 0.1, x: 0.5, y: 0.5, size: 0.4 },
      ],
    },
    {
      id: 'deep2', mode: 'dark', from: dark(10, 0.12), to: dark(0, 0.04), ink: '#ffffff', accent,
      glows: [
        { color: secondary, opacity: 0.28, x: 0.14, y: 0.16, size: 0.5 },
        { color: primary, opacity: 0.36, x: 0.86, y: 0.86, size: 0.52 },
        { color: tint, opacity: 0.1, x: 0.42, y: 0.6, size: 0.36 },
      ],
    },
  ];
}
