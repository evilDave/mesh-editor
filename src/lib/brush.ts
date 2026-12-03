import { gridX, gridY, type MeshGrid } from './interpolate';
import type { BedMeshProfile, Rect } from './klipperConfig';
import type { Rgb } from './colourMap';

export interface BrushSettings {
  /** mm */
  radius: number;
  /** mm per second at the centre while held */
  strength: number;
  /** Shape of the taper from full strength at the centre to zero at the edge: 0 broad, 0.5 bell, 1 sharp peak */
  falloff: number;
}

export const DEFAULT_BRUSH: BrushSettings = { radius: 25, strength: 0.05, falloff: 0.5 };

export const BRUSH_LIMITS = {
  radius: { min: 2, max: 150, step: 1 },
  strength: { min: 0.001, max: 0.1, step: 0.001 },
  falloff: { min: 0, max: 1, step: 0.05 },
};

// Hues absent from the blue–white–red height palette so the spot reads on any part of the mesh
export const BRUSH_TINT: Record<'push' | 'pull', Rgb> = { push: [0.2, 1, 0.4], pull: [1, 0.25, 1] };

export const SPOT_OPACITY = 0.55;

/** Dashed line marking the brush's outer edge, beyond which it has no effect */
export const RIM_OPACITY = 0.95;
/** One dash plus one gap, measured along the rim */
export const RIM_DASH_PERIOD_MM = 4;

/** Warps distance before the smooth taper: above 1 holds strength out towards the edge, below 1 concentrates it centrally */
export function brushExponent(brush: BrushSettings): number {
  return 4 ** (1 - 2 * brush.falloff);
}

/** Matches 1 − smoothstep(0, 1, (distance / radius) ^ exponent) used by the 3D spot shader */
export function brushWeight(distance: number, brush: BrushSettings): number {
  if (distance >= brush.radius) return 0;
  const t = (distance / brush.radius) ** brushExponent(brush);
  return 1 - t * t * (3 - 2 * t);
}

/** True while any part of the brush overlaps the mesh area, so its very edge can be used on the mesh's boundary */
export function brushReaches(x: number, y: number, area: Rect, brush: BrushSettings): boolean {
  const dx = Math.max(area.minX - x, 0, x - area.maxX);
  const dy = Math.max(area.minY - y, 0, y - area.maxY);
  return Math.hypot(dx, dy) < brush.radius;
}

export function brushTouches(profile: BedMeshProfile, x: number, y: number, brush: BrushSettings): boolean {
  const grid: MeshGrid = { ...profile, values: profile.points };
  for (let j = 0; j < profile.yCount; j++) {
    for (let i = 0; i < profile.xCount; i++) {
      if (brushWeight(Math.hypot(gridX(grid, i) - x, gridY(grid, j) - y), brush) > 0) return true;
    }
  }
  return false;
}

/** Raises every probe point by amount × weight; returns the original points when none fall under the brush */
export function applyBrush(
  profile: BedMeshProfile,
  x: number,
  y: number,
  amount: number,
  brush: BrushSettings,
): number[][] {
  const grid: MeshGrid = { ...profile, values: profile.points };
  let changed = false;
  const points = profile.points.map((row, j) =>
    row.map((z, i) => {
      const weight = brushWeight(Math.hypot(gridX(grid, i) - x, gridY(grid, j) - y), brush);
      if (weight <= 0) return z;
      changed = true;
      return z + amount * weight;
    }),
  );
  return changed ? points : profile.points;
}
