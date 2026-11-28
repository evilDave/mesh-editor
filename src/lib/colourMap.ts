import type { MeshStats } from './meshStats';

/** Mainsail heightmap visualMap palette, low to high */
export const PALETTE = [
  '#313695',
  '#4575b4',
  '#74add1',
  '#abd9e9',
  '#e0f3f8',
  '#ffffbf',
  '#fee090',
  '#fdae61',
  '#f46d43',
  '#d73027',
  '#a50026',
];

export type Rgb = [number, number, number];

export interface ColourRange {
  min: number;
  max: number;
}

const PALETTE_RGB: Rgb[] = PALETTE.map((hex) => [
  parseInt(hex.slice(1, 3), 16) / 255,
  parseInt(hex.slice(3, 5), 16) / 255,
  parseInt(hex.slice(5, 7), 16) / 255,
]);

/** sRGB components in 0..1 */
export function colourAt(t: number): Rgb {
  const clamped = Math.min(1, Math.max(0, t));
  const scaled = clamped * (PALETTE_RGB.length - 1);
  const index = Math.min(PALETTE_RGB.length - 2, Math.floor(scaled));
  const f = scaled - index;
  const a = PALETTE_RGB[index];
  const b = PALETTE_RGB[index + 1];
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
}

export function colourForValue(value: number, range: ColourRange): Rgb {
  const span = range.max - range.min;
  return colourAt(span > 0 ? (value - range.min) / span : 0.5);
}

export function cssColour([r, g, b]: Rgb): string {
  return `rgb(${Math.round(r * 255)}, ${Math.round(g * 255)}, ${Math.round(b * 255)})`;
}

/** Scaled gradient spans the mesh's own min/max; otherwise it is symmetric about zero so the flat plane stays neutral */
export function colourRangeFor(stats: MeshStats, scaleGradient: boolean): ColourRange {
  if (scaleGradient) return { min: stats.min.z, max: stats.max.z };
  const extent = Math.max(Math.abs(stats.min.z), Math.abs(stats.max.z), 0.001);
  return { min: -extent, max: extent };
}
