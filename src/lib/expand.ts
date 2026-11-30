import type { BedMeshProfile, Rect } from './klipperConfig';

/*
 * Expanding only touches the saved [bed_mesh <name>] profile, never the [bed_mesh] config section.
 *
 * In klippy/extras/bed_mesh.py, ProfileManager.load_profile() builds the ZMesh purely from the saved profile's own
 * min_x/max_x/min_y/max_y, x_count/y_count, algo and points. The [bed_mesh] mesh_min, mesh_max and probe_count options
 * are only read by BedMeshCalibrate to decide where to probe, so they play no part when a profile is used for printing.
 *
 * ZMesh.calc_z() looks the mesh up at the nozzle's X/Y, and _get_linear_index() clamps anything beyond the mesh to its
 * edge (which is the flat ribbon expansion replaces). Nothing compares the mesh bounds with the axis travel limits, so
 * points past the probe's reach, or even past the bed, are harmless: the nozzle simply never visits them.
 */

// Ignores rounding noise in a gap so it never adds a whole row of points for a fraction of a micron
const GAP_TOLERANCE_MM = 0.001;

/** Klipper refuses lagrange interpolation beyond this many points on either axis because it oscillates */
export const LAGRANGE_MAX_POINTS = 6;

/** Rows or columns of points added on each side of the mesh; front is the min Y side */
export interface MeshExpansion {
  left: number;
  right: number;
  front: number;
  back: number;
}

const spacing = (min: number, max: number, count: number) => (max - min) / (count - 1);
const pointsToCover = (gap: number, step: number) => Math.max(0, Math.ceil((gap - GAP_TOLERANCE_MM) / step));
// Klipper's own spacing is whole hundredths of a mm, so this only trims floating point noise from the new bounds
export const tidy = (value: number) => Math.round(value * 1e6) / 1e6;

/** Points needed at the measured spacing for the mesh to reach every edge of the bed; null when it already does */
export function planExpansion(profile: BedMeshProfile, bed: Rect): MeshExpansion | null {
  if (profile.xCount < 2 || profile.yCount < 2) return null;
  const dx = spacing(profile.minX, profile.maxX, profile.xCount);
  const dy = spacing(profile.minY, profile.maxY, profile.yCount);
  const added: MeshExpansion = {
    left: pointsToCover(profile.minX - bed.minX, dx),
    right: pointsToCover(bed.maxX - profile.maxX, dx),
    front: pointsToCover(profile.minY - bed.minY, dy),
    back: pointsToCover(bed.maxY - profile.maxY, dy),
  };
  return Object.values(added).some(Boolean) ? added : null;
}

export function expandedCounts(profile: BedMeshProfile, added: MeshExpansion) {
  return { xCount: profile.xCount + added.left + added.right, yCount: profile.yCount + added.front + added.back };
}

export function exceedsLagrange(profile: BedMeshProfile, added: MeshExpansion): boolean {
  const { xCount, yCount } = expandedCounts(profile, added);
  return profile.algo === 'lagrange' && Math.max(xCount, yCount) > LAGRANGE_MAX_POINTS;
}

/** Repeats the nearest edge or corner value outwards, matching what Klipper uses beyond the mesh */
export function padGrid<T>(grid: T[][], added: MeshExpansion): T[][] {
  const rows = grid.length;
  const columns = grid[0]?.length ?? 0;
  const clamp = (index: number, count: number) => Math.min(count - 1, Math.max(0, index));
  return Array.from({ length: rows + added.front + added.back }, (_, j) => {
    const row = grid[clamp(j - added.front, rows)];
    return Array.from({ length: columns + added.left + added.right }, (_, i) => row[clamp(i - added.left, columns)]);
  });
}

/** Keeps the spacing so every existing point stays exactly where, and at the value, it was */
export function expandProfile(profile: BedMeshProfile, added: MeshExpansion, algo = profile.algo): BedMeshProfile {
  const dx = spacing(profile.minX, profile.maxX, profile.xCount);
  const dy = spacing(profile.minY, profile.maxY, profile.yCount);
  return {
    ...profile,
    algo,
    points: padGrid(profile.points, added),
    minX: tidy(profile.minX - added.left * dx),
    maxX: tidy(profile.maxX + added.right * dx),
    minY: tidy(profile.minY - added.front * dy),
    maxY: tidy(profile.maxY + added.back * dy),
    ...expandedCounts(profile, added),
  };
}
