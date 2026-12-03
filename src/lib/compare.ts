import { gridX, gridY, nearestGridPoint, type MeshGrid } from './interpolate';
import type { Rect } from './klipperConfig';

export type CompareRole = 'a' | 'b';

export const COMPARE_ROLES: CompareRole[] = ['a', 'b'];

export const ROLE_TINT: Record<CompareRole, string> = { a: '#22d3ee', b: '#f472b6' };

export const MULTI_TINT = { latest: ROLE_TINT.a, other: '#9ca3af' };

export type RoleKeys = Record<CompareRole, string | null>;

export interface CompareSelection {
  roles: RoleKeys;
  /** Meshes being averaged, in the order they were added or last chosen; empty unless averaging */
  multi: string[];
  averaging: boolean;
}

export interface GridSet {
  a: MeshGrid;
  b: MeshGrid;
  /** b − a */
  diff: MeshGrid;
}

export interface MeshComparison {
  area: Rect;
  /** Both surfaces resampled over the overlapping area at A's resolution */
  surface: GridSet;
  /** A's probe points that fall within the overlap, with B sampled at the same positions */
  probed: GridSet;
  sameLayout: boolean;
}

/** Assigning a role to the mesh already holding it clears it; a mesh can only hold one role */
export function toggleRole(roles: RoleKeys, role: CompareRole, key: string): RoleKeys {
  if (roles[role] === key) return { ...roles, [role]: null };
  const other: CompareRole = role === 'a' ? 'b' : 'a';
  return { [role]: key, [other]: roles[other] === key ? null : roles[other] } as RoleKeys;
}

const roleKeys = (roles: RoleKeys) => [roles.a, roles.b].filter((k): k is string => Boolean(k));

/** Averaging starts from A then B; returning to A/B keeps the first two averaged meshes */
export function withAveraging(selection: CompareSelection, averaging: boolean): CompareSelection {
  if (averaging === selection.averaging) return selection;
  if (averaging) return { roles: { a: null, b: null }, multi: roleKeys(selection.roles), averaging };
  return { roles: { a: selection.multi[0] ?? null, b: selection.multi[1] ?? null }, multi: [], averaging };
}

/** Choosing a third mesh for A/B starts averaging, which carries on until switched back, even with no meshes left */
export function toggleMulti(selection: CompareSelection, key: string): CompareSelection {
  const current = selection.averaging ? selection.multi : roleKeys(selection.roles);
  const multi = current.includes(key) ? current.filter((k) => k !== key) : [...current, key];
  return { roles: { a: null, b: null }, multi, averaging: true };
}

/** Moves an averaged mesh to the end so it becomes the latest; other meshes are left alone */
export function makeLatest(multi: string[], key: string): string[] {
  if (!multi.includes(key) || multi[multi.length - 1] === key) return multi;
  return [...multi.filter((k) => k !== key), key];
}

export function overlapArea(a: Rect, b: Rect): Rect | null {
  const area = {
    minX: Math.max(a.minX, b.minX),
    maxX: Math.min(a.maxX, b.maxX),
    minY: Math.max(a.minY, b.minY),
    maxY: Math.min(a.maxY, b.maxY),
  };
  return area.maxX > area.minX && area.maxY > area.minY ? area : null;
}

function locate(value: number, min: number, max: number, count: number) {
  if (count < 2 || max === min) return { index: 0, t: 0 };
  const f = Math.min(count - 1, Math.max(0, ((value - min) / (max - min)) * (count - 1)));
  const index = Math.min(count - 2, Math.floor(f));
  return { index, t: f - index };
}

/** Bilinear sample, clamped to the grid bounds */
export function sampleGrid(grid: MeshGrid, x: number, y: number): number {
  const cx = locate(x, grid.minX, grid.maxX, grid.xCount);
  const cy = locate(y, grid.minY, grid.maxY, grid.yCount);
  const at = (i: number, j: number) => grid.values[Math.min(j, grid.yCount - 1)][Math.min(i, grid.xCount - 1)];
  const lower = at(cx.index, cy.index) * (1 - cx.t) + at(cx.index + 1, cy.index) * cx.t;
  const upper = at(cx.index, cy.index + 1) * (1 - cx.t) + at(cx.index + 1, cy.index + 1) * cx.t;
  return lower * (1 - cy.t) + upper * cy.t;
}

function gridSet(
  area: Rect,
  xCount: number,
  yCount: number,
  sample: (i: number, j: number) => [number, number],
): GridSet {
  const make = (): MeshGrid => ({ ...area, xCount, yCount, values: [] });
  const set = { a: make(), b: make(), diff: make() };
  for (let j = 0; j < yCount; j++) {
    const rows = { a: [] as number[], b: [] as number[], diff: [] as number[] };
    for (let i = 0; i < xCount; i++) {
      const [a, b] = sample(i, j);
      rows.a.push(a);
      rows.b.push(b);
      rows.diff.push(b - a);
    }
    set.a.values.push(rows.a);
    set.b.values.push(rows.b);
    set.diff.values.push(rows.diff);
  }
  return set;
}

function resampledCount(span: number, min: number, max: number, count: number): number {
  const step = count > 1 ? (max - min) / (count - 1) : 0;
  return step > 0 ? Math.max(2, Math.round(span / step) + 1) : 2;
}

function indicesWithin(count: number, coord: (index: number) => number, min: number, max: number): number[] {
  const tolerance = (max - min) * 1e-6;
  return Array.from({ length: count }, (_, index) => index).filter(
    (index) => coord(index) >= min - tolerance && coord(index) <= max + tolerance,
  );
}

/** Differences B against A over the area both meshes cover; null when they don't overlap */
export function compareMeshes(surfaceA: MeshGrid, surfaceB: MeshGrid, probedA: MeshGrid): MeshComparison | null {
  const area = overlapArea(surfaceA, surfaceB);
  if (!area) return null;

  const columns = indicesWithin(probedA.xCount, (i) => gridX(probedA, i), area.minX, area.maxX);
  const rows = indicesWithin(probedA.yCount, (j) => gridY(probedA, j), area.minY, area.maxY);
  if (!columns.length || !rows.length) return null;

  const xCount = resampledCount(area.maxX - area.minX, surfaceA.minX, surfaceA.maxX, surfaceA.xCount);
  const yCount = resampledCount(area.maxY - area.minY, surfaceA.minY, surfaceA.maxY, surfaceA.yCount);
  const resampled: MeshGrid = { ...area, xCount, yCount, values: [] };
  const surface = gridSet(area, xCount, yCount, (i, j) => {
    const x = gridX(resampled, i);
    const y = gridY(resampled, j);
    return [sampleGrid(surfaceA, x, y), sampleGrid(surfaceB, x, y)];
  });

  const probedArea: Rect = {
    minX: gridX(probedA, columns[0]),
    maxX: gridX(probedA, columns[columns.length - 1]),
    minY: gridY(probedA, rows[0]),
    maxY: gridY(probedA, rows[rows.length - 1]),
  };
  const probed = gridSet(probedArea, columns.length, rows.length, (i, j) => {
    const column = columns[i];
    const row = rows[j];
    return [probedA.values[row][column], sampleGrid(surfaceB, gridX(probedA, column), gridY(probedA, row))];
  });

  const sameLayout =
    surfaceA.xCount === surfaceB.xCount &&
    surfaceA.yCount === surfaceB.yCount &&
    surfaceA.minX === surfaceB.minX &&
    surfaceA.maxX === surfaceB.maxX &&
    surfaceA.minY === surfaceB.minY &&
    surfaceA.maxY === surfaceB.maxY;

  return { area, surface, probed, sameLayout };
}

export function comparisonAt(comparison: MeshComparison, x: number, y: number) {
  const { area, surface } = comparison;
  if (x < area.minX || x > area.maxX || y < area.minY || y > area.maxY) return null;
  const { row, column, z } = nearestGridPoint(surface.diff, x, y);
  return { a: surface.a.values[row][column], b: surface.b.values[row][column], diff: z };
}

export function unionArea(rects: Rect[]): Rect {
  return {
    minX: Math.min(...rects.map((r) => r.minX)),
    maxX: Math.max(...rects.map((r) => r.maxX)),
    minY: Math.min(...rects.map((r) => r.minY)),
    maxY: Math.max(...rects.map((r) => r.maxY)),
  };
}

function covers(grid: MeshGrid, x: number, y: number): boolean {
  const tx = (grid.maxX - grid.minX) * 1e-6;
  const ty = (grid.maxY - grid.minY) * 1e-6;
  return x >= grid.minX - tx && x <= grid.maxX + tx && y >= grid.minY - ty && y <= grid.maxY + ty;
}

function distanceTo(grid: MeshGrid, x: number, y: number): number {
  return Math.hypot(Math.max(grid.minX - x, 0, x - grid.maxX), Math.max(grid.minY - y, 0, y - grid.maxY));
}

/** Mean of the meshes covering each point, over the area any of them covers, at the resolution of the mesh with the most points */
export function averageMeshes(grids: MeshGrid[]): MeshGrid {
  const largest = grids.reduce((best, grid) => (grid.xCount * grid.yCount > best.xCount * best.yCount ? grid : best));
  const area = unionArea(grids);
  const xCount = resampledCount(area.maxX - area.minX, largest.minX, largest.maxX, largest.xCount);
  const yCount = resampledCount(area.maxY - area.minY, largest.minY, largest.maxY, largest.yCount);
  const average: MeshGrid = { ...area, xCount, yCount, values: [] };
  for (let j = 0; j < yCount; j++) {
    const row: number[] = [];
    for (let i = 0; i < xCount; i++) {
      const x = gridX(average, i);
      const y = gridY(average, j);
      const covering = grids.filter((grid) => covers(grid, x, y));
      // Corners of the bounding area that no mesh reaches borrow from the closest mesh
      const sources = covering.length
        ? covering
        : [grids.reduce((best, grid) => (distanceTo(grid, x, y) < distanceTo(best, x, y) ? grid : best))];
      row.push(sources.reduce((sum, grid) => sum + sampleGrid(grid, x, y), 0) / sources.length);
    }
    average.values.push(row);
  }
  return average;
}

/** A reference surface sampled at each probe point as a, against the probed heights as b */
export function probedAgainst(probed: MeshGrid, reference: MeshGrid): GridSet {
  return gridSet(probed, probed.xCount, probed.yCount, (i, j) => [
    sampleGrid(reference, gridX(probed, i), gridY(probed, j)),
    probed.values[j][i],
  ]);
}

/** grid − average at each of the grid's own points */
export function deviationFrom(grid: MeshGrid, average: MeshGrid): MeshGrid {
  return {
    ...grid,
    values: grid.values.map((row, j) => row.map((z, i) => z - sampleGrid(average, gridX(grid, i), gridY(grid, j)))),
  };
}

export function averageAt(average: MeshGrid, latest: MeshGrid | null, x: number, y: number) {
  if (!covers(average, x, y)) return null;
  const point = nearestGridPoint(average, x, y);
  const value = latest && covers(latest, point.x, point.y) ? sampleGrid(latest, point.x, point.y) : null;
  return { average: point.z, latest: value, diff: value === null ? null : value - point.z };
}
