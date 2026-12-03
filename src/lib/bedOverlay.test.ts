import { describe, expect, it } from 'vitest';
import { bedOverlayLines, drapeLine, surfaceZ } from './bedOverlay';
import type { MeshGrid } from './interpolate';

const grid: MeshGrid = {
  minX: 0,
  maxX: 20,
  minY: 0,
  maxY: 20,
  xCount: 3,
  yCount: 3,
  values: [
    [0, 1, 2],
    [1, 3, 1],
    [0, 0, 4],
  ],
};

describe('bedOverlayLines', () => {
  it('draws the 10 mm grid and bed edges only where the mesh is', () => {
    const lines = bedOverlayLines(
      { minX: 0, maxX: 248, minY: 0, maxY: 228 },
      { minX: 2, maxX: 35, minY: -5, maxY: 21 },
    );
    const vertical = lines.filter((l) => l.x0 === l.x1);
    const horizontal = lines.filter((l) => l.y0 === l.y1);
    expect(vertical.map((l) => l.x0)).toEqual([10, 20, 30]);
    expect(vertical.every((l) => l.y0 === 0 && l.y1 === 21 && !l.edge)).toBe(true);
    expect(horizontal.map((l) => [l.y0, l.edge])).toEqual([
      [0, true],
      [10, false],
      [20, false],
    ]);
    expect(horizontal[0]).toMatchObject({ x0: 2, x1: 35 });
  });

  it('marks bed edges that fall between grid steps', () => {
    const lines = bedOverlayLines({ minX: 0, maxX: 25, minY: 0, maxY: 10 }, { minX: 0, maxX: 30, minY: 0, maxY: 10 });
    expect(lines.filter((l) => l.edge && l.x0 === l.x1).map((l) => l.x0)).toEqual([0, 25]);
  });
});

describe('surfaceZ', () => {
  it('matches the vertices and splits cells along the min-corner diagonal', () => {
    expect(surfaceZ(grid, 10, 10)).toBe(3);
    expect(surfaceZ(grid, 20, 20)).toBe(4);
    expect(surfaceZ(grid, 5, 5)).toBeCloseTo(1.5);
    expect(surfaceZ(grid, 7.5, 2.5)).toBeCloseTo(0.75 + 0.5);
  });
});

describe('drapeLine', () => {
  it('breaks at cell edges and diagonals', () => {
    const path = drapeLine(grid, { x0: 5, y0: 0, x1: 5, y1: 20, edge: false });
    expect(path.map(([, y]) => y)).toEqual([0, 5, 10, 15, 20]);
    expect(path.every(([x, y, z]) => x === 5 && z === surfaceZ(grid, x, y))).toBe(true);
  });
});
