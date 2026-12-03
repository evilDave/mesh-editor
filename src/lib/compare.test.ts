import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseKlipperConfig } from './klipperConfig';
import { interpolatedGrid, probedGrid, type MeshGrid } from './interpolate';
import {
  averageAt,
  averageMeshes,
  compareMeshes,
  deviationFrom,
  makeLatest,
  overlapArea,
  probedAgainst,
  sampleGrid,
  withAveraging,
  toggleMulti,
  toggleRole,
} from './compare';

const sample = readFileSync(new URL('./__fixtures__/printer.cfg', import.meta.url), 'utf8');

const plane = (
  rect: { minX: number; maxX: number; minY: number; maxY: number },
  count: number,
  z: (x: number, y: number) => number,
): MeshGrid => ({
  ...rect,
  xCount: count,
  yCount: count,
  values: Array.from({ length: count }, (_, j) =>
    Array.from({ length: count }, (_, i) =>
      z(
        rect.minX + ((rect.maxX - rect.minX) * i) / (count - 1),
        rect.minY + ((rect.maxY - rect.minY) * j) / (count - 1),
      ),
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

describe('toggleMulti', () => {
  const pair = { roles: { a: 'm1', b: 'm2' }, multi: [], averaging: false };

  it('starts averaging when a third mesh joins an A/B pair', () => {
    expect(toggleMulti(pair, 'm3')).toEqual({
      roles: { a: null, b: null },
      multi: ['m1', 'm2', 'm3'],
      averaging: true,
    });
  });

  it('adds and removes meshes while averaging', () => {
    const three = toggleMulti(pair, 'm3');
    expect(toggleMulti(three, 'm4').multi).toEqual(['m1', 'm2', 'm3', 'm4']);
    expect(toggleMulti(toggleMulti(three, 'm4'), 'm2').multi).toEqual(['m1', 'm3', 'm4']);
  });

  it('keeps averaging down to one mesh and after none remain', () => {
    const one = toggleMulti(toggleMulti(toggleMulti(pair, 'm3'), 'm1'), 'm2');
    expect(one).toEqual({ roles: { a: null, b: null }, multi: ['m3'], averaging: true });
    expect(toggleMulti(one, 'm3')).toEqual({ roles: { a: null, b: null }, multi: [], averaging: true });
  });

  it('builds an average from nothing', () => {
    const empty = withAveraging({ roles: { a: null, b: null }, multi: [], averaging: false }, true);
    expect(empty.averaging).toBe(true);
    expect(toggleMulti(empty, 'm1')).toEqual({ roles: { a: null, b: null }, multi: ['m1'], averaging: true });
  });
});

describe('makeLatest', () => {
  it('moves an averaged mesh to the end, keeping the others in order', () => {
    expect(makeLatest(['m1', 'm2', 'm3'], 'm1')).toEqual(['m2', 'm3', 'm1']);
  });

  it('leaves the order alone for the latest mesh or one not being averaged', () => {
    const multi = ['m1', 'm2', 'm3'];
    expect(makeLatest(multi, 'm3')).toBe(multi);
    expect(makeLatest(multi, 'm4')).toBe(multi);
  });
});

describe('withAveraging', () => {
  it('averages whichever of A and B are chosen, A first', () => {
    expect(withAveraging({ roles: { a: 'm1', b: 'm2' }, multi: [], averaging: false }, true).multi).toEqual([
      'm1',
      'm2',
    ]);
    expect(withAveraging({ roles: { a: null, b: 'm2' }, multi: [], averaging: false }, true).multi).toEqual(['m2']);
  });

  it('returns the first two averaged meshes to A and B', () => {
    const averaging = { roles: { a: null, b: null }, multi: ['m1', 'm2', 'm3'], averaging: true };
    expect(withAveraging(averaging, false)).toEqual({ roles: { a: 'm1', b: 'm2' }, multi: [], averaging: false });
  });
});

describe('averageMeshes', () => {
  it('averages identical layouts point for point', () => {
    const rect = { minX: 0, maxX: 100, minY: 0, maxY: 100 };
    const meshes = [0, 0.03, 0.06].map((offset) => plane(rect, 5, (x) => x * 0.001 + offset));
    const average = averageMeshes(meshes);
    expect(average.xCount).toBe(5);
    expect(average.values[2][4]).toBeCloseTo(0.1 + 0.03, 10);
    deviationFrom(meshes[2], average)
      .values.flat()
      .forEach((d) => expect(d).toBeCloseTo(0.03, 10));
  });

  it('covers the union, averaging only the meshes present at each point', () => {
    const a = plane({ minX: 0, maxX: 100, minY: 0, maxY: 100 }, 5, () => 0);
    const b = plane({ minX: 50, maxX: 150, minY: 0, maxY: 100 }, 5, () => 0.2);
    const c = plane({ minX: 0, maxX: 150, minY: 0, maxY: 100 }, 7, () => 0.1);
    const average = averageMeshes([a, b, c]);
    expect(average).toMatchObject({ minX: 0, maxX: 150, minY: 0, maxY: 100, xCount: 7 });
    expect(averageAt(average, b, 0, 50)).toEqual({ average: 0.05, latest: null, diff: null });
    expect(averageAt(average, b, 75, 50)?.average).toBeCloseTo(0.1, 10);
    expect(averageAt(average, b, 150, 50)?.diff).toBeCloseTo(0.05, 10);
  });

  it('keeps the resolution of the mesh with the most points, whatever the order', () => {
    const rect = { minX: 0, maxX: 100, minY: 0, maxY: 100 };
    const coarse = plane(rect, 5, () => 0);
    const fine = plane(rect, 7, () => 0.1);
    expect(averageMeshes([coarse, fine])).toMatchObject({ xCount: 7, yCount: 7 });
    expect(averageMeshes([fine, coarse])).toMatchObject({ xCount: 7, yCount: 7 });
  });

  it('measures probe points against a reference surface', () => {
    const rect = { minX: 0, maxX: 100, minY: 0, maxY: 100 };
    const reference = plane(rect, 5, (x) => x * 0.001);
    const probed = plane(rect, 3, (x) => x * 0.001 + 0.02);
    const pull = probedAgainst(probed, reference);
    expect(pull.diff.xCount).toBe(3);
    pull.diff.values.flat().forEach((d) => expect(d).toBeCloseTo(0.02, 10));
    expect(pull.b.values).toEqual(probed.values);
  });

  it('fills corners no mesh reaches from the closest mesh', () => {
    const a = plane({ minX: 0, maxX: 50, minY: 0, maxY: 50 }, 3, () => 0.1);
    const b = plane({ minX: 50, maxX: 100, minY: 50, maxY: 100 }, 3, () => 0.3);
    const average = averageMeshes([a, b]);
    expect(average.values[0][average.xCount - 1]).toBeCloseTo(0.1, 10);
    expect(average.values[average.yCount - 1][0]).toBeCloseTo(0.1, 10);
    expect(average.values.flat().every(Number.isFinite)).toBe(true);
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
