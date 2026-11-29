import { gridX, gridY, type MeshGrid } from './interpolate';
import type { Rect } from './klipperConfig';

export const BED_GRID_MM = 10;

// Light magenta is a hue the blue–white–red height palette never uses, so it reads across the whole mesh
export const BED_OVERLAY_COLOUR = '#ec8fe3';
export const BED_OVERLAY_OPACITY = { grid: 0.55, edge: 0.9 };

/** Axis-aligned line in bed coordinates; edge lines mark the physical edge of the bed */
export interface OverlayLine {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  edge: boolean;
}

/** Grid lines sit on whole multiples of the step in printer coordinates; everything is clipped to where the mesh is */
export function bedOverlayLines(bed: Rect, area: Rect, step = BED_GRID_MM): OverlayLine[] {
  const minX = Math.max(bed.minX, area.minX);
  const maxX = Math.min(bed.maxX, area.maxX);
  const minY = Math.max(bed.minY, area.minY);
  const maxY = Math.min(bed.maxY, area.maxY);
  if (minX >= maxX || minY >= maxY) return [];

  const positions = (from: number, to: number, lo: number, hi: number) => {
    const found = new Map<number, boolean>();
    for (let v = Math.ceil(from / step) * step; v <= to + 1e-9; v += step) found.set(v, false);
    found.set(from, true);
    found.set(to, true);
    return [...found].filter(([v]) => v >= lo - 1e-9 && v <= hi + 1e-9);
  };

  return [
    ...positions(bed.minX, bed.maxX, minX, maxX).map(([x, edge]) => ({ x0: x, y0: minY, x1: x, y1: maxY, edge })),
    ...positions(bed.minY, bed.maxY, minY, maxY).map(([y, edge]) => ({ x0: minX, y0: y, x1: maxX, y1: y, edge })),
  ];
}

function cellAt(value: number, min: number, max: number, count: number) {
  const step = (max - min) / (count - 1);
  const f = (value - min) / step;
  const index = Math.min(count - 2, Math.max(0, Math.floor(f)));
  return { index, t: f - index, step };
}

/** Height of the surface as drawn, where each cell is split into two triangles along its diagonal from the min corner */
export function surfaceZ(grid: MeshGrid, x: number, y: number): number {
  const cx = cellAt(x, grid.minX, grid.maxX, grid.xCount);
  const cy = cellAt(y, grid.minY, grid.maxY, grid.yCount);
  const row = grid.values[cy.index];
  const next = grid.values[cy.index + 1];
  const [a, b, c, d] = [row[cx.index], row[cx.index + 1], next[cx.index], next[cx.index + 1]];
  return cx.t >= cy.t ? a + (b - a) * cx.t + (d - b) * cy.t : a + (c - a) * cy.t + (d - c) * cx.t;
}

/** Breaks the line wherever it crosses a cell edge or diagonal, so the straight pieces between lie flat on the surface */
export function drapeLine(grid: MeshGrid, line: OverlayLine): [number, number, number][] {
  if (grid.xCount < 2 || grid.yCount < 2) return [];
  const vertical = line.x0 === line.x1;
  const [from, to] = vertical ? [line.y0, line.y1] : [line.x0, line.x1];
  const across = vertical
    ? cellAt(line.x0, grid.minX, grid.maxX, grid.xCount)
    : cellAt(line.y0, grid.minY, grid.maxY, grid.yCount);
  const count = vertical ? grid.yCount : grid.xCount;
  const along = (index: number) => (vertical ? gridY(grid, index) : gridX(grid, index));
  const stops = [from, to];
  for (let k = 0; k < count; k++) {
    stops.push(along(k));
    if (k < count - 1) stops.push(along(k) + across.t * (along(k + 1) - along(k)));
  }
  return [...new Set(stops.filter((v) => v >= from && v <= to))]
    .sort((p, q) => p - q)
    .map((v) => (vertical ? [line.x0, v, surfaceZ(grid, line.x0, v)] : [v, line.y0, surfaceZ(grid, v, line.y0)]));
}
