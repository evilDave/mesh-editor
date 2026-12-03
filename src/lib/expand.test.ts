import { describe, expect, it } from 'vitest';
import { exceedsLagrange, expandProfile, padGrid, planExpansion } from './expand';
import { interpolatedGrid } from './interpolate';
import { FLAT_EXTENSION } from './extrapolate';
import { createEditable, expandEditable, measuredArea, pointMarks, restoreSnapshot, snapshotOf } from './editable';
import type { BedMeshProfile, Rect } from './klipperConfig';

// Spacing as Klipper saved the sample printer's 17×17 mesh: 13.21 mm in X and 11.68 mm in Y from (2, 2)
const measured: BedMeshProfile = {
  name: 'dkc',
  version: 1,
  points: Array.from({ length: 17 }, (_, j) =>
    Array.from({ length: 17 }, (_, i) => Math.sin(i / 3) * 0.1 + Math.cos(j / 4) * 0.05),
  ),
  minX: 2,
  maxX: 213.36,
  minY: 2,
  maxY: 188.88000000000005,
  xCount: 17,
  yCount: 17,
  xPps: 3,
  yPps: 3,
  algo: 'bicubic',
  tension: 0.2,
};
const bed: Rect = { minX: 0, maxX: 248, minY: 0, maxY: 228 };

describe('planExpansion', () => {
  it('adds enough points at the measured spacing to reach every bed edge', () => {
    expect(planExpansion(measured, bed)).toEqual({ left: 1, right: 3, front: 1, back: 4 });
  });

  it('adds nothing when the mesh already reaches the bed', () => {
    expect(planExpansion(measured, { minX: 2, maxX: 213.36, minY: 2, maxY: 188.88 })).toBeNull();
  });
});

describe('expandProfile', () => {
  const added = planExpansion(measured, bed)!;
  const expanded = expandProfile(measured, added);

  it('covers the bed without moving any measured point', () => {
    expect(expanded.xCount).toBe(21);
    expect(expanded.yCount).toBe(22);
    expect(expanded.minX).toBeCloseTo(-11.21, 6);
    expect(expanded.maxX).toBeCloseTo(252.99, 6);
    expect(expanded.minY).toBeCloseTo(-9.68, 6);
    expect(expanded.maxY).toBeCloseTo(235.6, 6);
    expect(expanded.minX).toBeLessThanOrEqual(bed.minX);
    expect(expanded.maxY).toBeGreaterThanOrEqual(bed.maxY);
    const rows = expanded.points
      .slice(added.front, added.front + 17)
      .map((row) => row.slice(added.left, added.left + 17));
    expect(rows).toEqual(measured.points);
  });

  it('fills added points with the nearest edge or corner value', () => {
    const last = measured.points[16];
    expect(expanded.points[0][0]).toBe(measured.points[0][0]);
    expect(expanded.points[21][20]).toBe(last[16]);
    expect(expanded.points[5][20]).toBe(measured.points[4][16]);
    expect(expanded.points[21][3]).toBe(last[2]);
  });

  it('leaves the bicubic surface over the measured area as it was', () => {
    const before = interpolatedGrid(measured);
    const after = interpolatedGrid(expanded);
    const mult = measured.xPps + 1;
    before.values.forEach((row, j) =>
      row.forEach((z, i) => expect(after.values[j + added.front * mult][i + added.left * mult]).toBeCloseTo(z, 9)),
    );
  });
});

describe('padGrid', () => {
  it('repeats edges and corners outwards', () => {
    expect(
      padGrid(
        [
          [1, 2],
          [3, 4],
        ],
        { left: 1, right: 0, front: 0, back: 1 },
      ),
    ).toEqual([
      [1, 1, 2],
      [3, 3, 4],
      [3, 3, 4],
    ]);
  });
});

describe('exceedsLagrange', () => {
  it('flags lagrange meshes that would pass 6 points on an axis', () => {
    const small = { ...measured, algo: 'lagrange', xCount: 5, yCount: 5 };
    expect(exceedsLagrange(small, { left: 1, right: 0, front: 0, back: 0 })).toBe(false);
    expect(exceedsLagrange(small, { left: 1, right: 1, front: 0, back: 0 })).toBe(true);
    expect(exceedsLagrange(measured, { left: 5, right: 5, front: 5, back: 5 })).toBe(false);
  });
});

describe('expandEditable', () => {
  const mesh = createEditable(measured, 'test', { travel: bed, probe: null, home: null, zeroReference: null }, []);
  const edited = {
    ...mesh,
    profile: {
      ...mesh.profile,
      points: mesh.profile.points.map((row, j) => row.map((z, i) => (j === 0 && i === 0 ? z + 0.1 : z))),
    },
  };
  const added = planExpansion(measured, bed)!;
  const expanded = expandEditable(edited, added, undefined, FLAT_EXTENSION);

  it('marks added points apart from measured ones and keeps edits marked', () => {
    const marks = pointMarks(expanded);
    expect(marks[0][0]).toMatchObject({ added: true, edited: false });
    expect(marks[1][1]).toMatchObject({ added: false, edited: true, original: measured.points[0][0] });
    expect(marks[1][2]).toMatchObject({ added: false, edited: false });
    expect(marks.flat().filter((m) => m.added)).toHaveLength(21 * 22 - 17 * 17);
  });

  it('copies the current value of an edited edge point into the added points beside it', () => {
    expect(expanded.profile.points[0][0]).toBe(edited.profile.points[0][0]);
  });

  it('reports the measured area', () => {
    expect(measuredArea(mesh)).toBeNull();
    const area = measuredArea(expanded)!;
    expect(area.minX).toBeCloseTo(2, 6);
    expect(area.maxX).toBeCloseTo(213.36, 6);
    expect(area.maxY).toBeCloseTo(188.88, 6);
  });

  it('switches algorithm when asked and undoes in one step, keeping a later rename', () => {
    const lagrange = { ...edited, profile: { ...edited.profile, algo: 'lagrange' } };
    const switched = expandEditable(lagrange, added, 'bicubic');
    expect(switched.profile.algo).toBe('bicubic');
    const renamed = { ...switched, profile: { ...switched.profile, name: 'renamed' } };
    const restored = restoreSnapshot(renamed, snapshotOf(lagrange));
    expect(restored.profile.points).toBe(lagrange.profile.points);
    expect(restored.profile.algo).toBe('lagrange');
    expect(restored.profile.name).toBe('renamed');
    expect(restored.measured).toEqual(mesh.measured);
  });
});
