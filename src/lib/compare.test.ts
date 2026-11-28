import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseKlipperConfig } from './klipperConfig';
import { interpolatedGrid, probedGrid, type MeshGrid } from './interpolate';
import { compareMeshes, overlapArea, sampleGrid, toggleRole } from './compare';

const sample = readFileSync(new URL('../../samples/printer.cfg', import.meta.url), 'utf8');

const plane = (rect: { minX: number; maxX: number; minY: number; maxY: number }, count: number, z: (x: number, y: number) => number): MeshGrid => ({
  ...rect,
  xCount: count,
  yCount: count,
  values: Array.from({ length: count }, (_, j) =>
    Array.from({ length: count }, (_, i) =>
      z(rect.minX + ((rect.maxX - rect.minX) * i) / (count - 1), rect.minY + ((rect.maxY - rect.minY) * j) / (count - 1)),
    ),
  ),
});

describe('toggleRole', () => {
  it('assigns, replaces and clears a role', () => {
    const assigned = toggleRole({ a: null, b: null }, 'a', 'm1');
    expect(assigned).toEqual({ a: 'm1', b: null });
    expect(toggleRole(assigned, 'a', 'm2')).toEqual({ a: 'm2', b: null });
    expect(toggleRole(assigned, 'a', 'm1')).toEqual({ a: null, b: null });
  });

  it('moves a mesh to the other role rather than holding both', () => {
    expect(toggleRole({ a: 'm1', b: 'm2' }, 'b', 'm1')).toEqual({ a: null, b: 'm1' });
  });
});

describe('sampleGrid', () => {
  it('reproduces a linear surface exactly between grid points', () => {
    const grid = plane({ minX: 0, maxX: 100, minY: 0, maxY: 50 }, 5, (x, y) => 0.01 * x - 0.02 * y);
    expect(sampleGrid(grid, 37.5, 12.3)).toBeCloseTo(0.375 - 0.246, 10);
  });

  it('clamps outside the grid bounds', () => {
    const grid = plane({ minX: 0, maxX: 10, minY: 0, maxY: 10 }, 3, (x) => x);
    expect(sampleGrid(grid, -5, 5)).toBe(0);
    expect(sampleGrid(grid, 50, 5)).toBe(10);
  });
});

describe('compareMeshes', () => {
  it('returns null when meshes do not overlap', () => {
    expect(overlapArea({ minX: 0, maxX: 10, minY: 0, maxY: 10 }, { minX: 10, maxX: 20, minY: 0, maxY: 10 })).toBeNull();
    const a = plane({ minX: 0, maxX: 10, minY: 0, maxY: 10 }, 3, () => 0);
    const b = plane({ minX: 20, maxX: 30, minY: 0, maxY: 10 }, 3, () => 0);
    expect(compareMeshes(a, b, a)).toBeNull();
  });

  it('differences identical layouts point for point', () => {
    const rect = { minX: 0, maxX: 100, minY: 0, maxY: 100 };
    const a = plane(rect, 5, (x) => x * 0.001);
    const b = plane(rect, 5, (x) => x * 0.001 + 0.05);
    const result = compareMeshes(a, b, a)!;
    expect(result.sameLayout).toBe(true);
    expect(result.area).toEqual(rect);
    expect(result.surface.diff.xCount).toBe(5);
    result.surface.diff.values.flat().forEach((d) => expect(d).toBeCloseTo(0.05, 10));
    expect(result.probed.a.values).toEqual(a.values);
  });

  it('limits the comparison to the overlap and keeps only A probe points inside it', () => {
    const a = plane({ minX: 0, maxX: 100, minY: 0, maxY: 100 }, 5, () => 0);
    const b = plane({ minX: 30, maxX: 200, minY: 0, maxY: 100 }, 4, () => 0.1);
    const result = compareMeshes(a, b, a)!;
    expect(result.sameLayout).toBe(false);
    expect(result.area).toEqual({ minX: 30, maxX: 100, minY: 0, maxY: 100 });
    expect(result.probed.diff.xCount).toBe(3);
    expect(result.probed.diff.minX).toBe(50);
    expect(result.probed.diff.yCount).toBe(5);
    result.probed.diff.values.flat().forEach((d) => expect(d).toBeCloseTo(0.1, 10));
  });

  it('compares sample meshes with different probe layouts', () => {
    const { meshes } = parseKlipperConfig(sample);
    const dkc = meshes.find((m) => m.name === 'dkc')!;
    const orig = meshes.find((m) => m.name === 'dkc_orig')!;
    const result = compareMeshes(interpolatedGrid(dkc), interpolatedGrid(orig), probedGrid(dkc))!;
    expect(result).not.toBeNull();
    expect(result.sameLayout).toBe(false);
    result.surface.diff.values.flat().forEach((d) => expect(Number.isFinite(d)).toBe(true));
    expect(result.probed.a.values.flat().every((z) => dkc.points.flat().includes(z))).toBe(true);
  });
});
