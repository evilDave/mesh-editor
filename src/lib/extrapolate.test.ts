import { describe, expect, it } from 'vitest';
import {
  DEFAULT_EXTENSION,
  FLAT_EXTENSION,
  extendLine,
  extrapolateRegion,
  sanitiseExtension,
  type ExtensionSettings,
} from './extrapolate';
import { padGrid } from './expand';
import { clearEdits, createEditable, editCounts, expandEditable, reextendEditable, revertToMeasured } from './editable';
import type { BedMeshProfile } from './klipperConfig';

const settings = (overrides: Partial<ExtensionSettings>): ExtensionSettings => ({ ...DEFAULT_EXTENSION, ...overrides });
const slope = settings({ method: 'slope', easing: 'none' });
const curvature = settings({ method: 'curvature', easing: 'none' });
const step = 10;
// Edge first, then inwards, as extendLine expects
const inwards = (f: (x: number) => number, count: number) => Array.from({ length: count }, (_, k) => f(-k * step));

describe('extendLine', () => {
  it('copies the edge value when flat', () => {
    expect(extendLine([0.3, 0.1, 0.2], step, 3, FLAT_EXTENSION)).toEqual([0.3, 0.3, 0.3]);
  });

  it('continues a straight line exactly without easing', () => {
    const line = inwards((x) => 0.1 + 0.002 * x, 5);
    extendLine(line, step, 4, slope).forEach((z, n) => expect(z).toBeCloseTo(0.1 + 0.002 * (n + 1) * step, 9));
  });

  it('continues a quadratic exactly without easing while it is flattening', () => {
    const f = (x: number) => -0.0001 * (x - 60) ** 2;
    extendLine(inwards(f, 6), step, 3, curvature).forEach((z, n) => expect(z).toBeCloseTo(f((n + 1) * step), 9));
  });

  it('never lets the slope pass the steepest measured one', () => {
    const line = inwards((x) => 0.0002 * (x + 50) ** 2, 6);
    const steepest = Math.max(...line.slice(1).map((z, k) => Math.abs(z - line[k]) / step));
    const values = [line[0], ...extendLine(line, step, 6, curvature)];
    values.slice(1).forEach((z, n) => expect(Math.abs(z - values[n]) / step).toBeLessThanOrEqual(steepest + 1e-12));
  });

  it('fades to flat beyond the easing distance', () => {
    const line = inwards((x) => 0.002 * x, 4);
    const values = extendLine(
      line,
      step,
      6,
      settings({ method: 'slope', easing: 'fade', easeDistance: { fade: 30, exponential: 5 } }),
    );
    expect(values[0]).toBeGreaterThan(0);
    expect(values[0]).toBeLessThan(0.002 * step);
    expect(values[3]).toBeCloseTo(values[5], 12);
    // The slope's integral over the fade is half of what the full slope would give
    expect(values[5]).toBeCloseTo(0.002 * 15, 9);
  });

  it('halves the slope every easing distance when exponential', () => {
    const line = inwards((x) => 0.002 * x, 4);
    const values = extendLine(
      line,
      step,
      20,
      settings({ method: 'slope', easing: 'exponential', easeDistance: { fade: 25, exponential: 10 } }),
    );
    expect(values[1] - values[0]).toBeCloseTo((values[0] - 0) / 2, 9);
    expect(values[19]).toBeLessThan((0.002 * 10) / Math.LN2);
  });

  it('falls back to a slope when there are too few points for a curvature', () => {
    const line = [0.2, 0.1];
    expect(extendLine(line, step, 2, curvature)).toEqual(extendLine(line, step, 2, slope));
  });
});

describe('extrapolateRegion', () => {
  const region = { column: 2, row: 1, xCount: 4, yCount: 3 };
  const plane = (i: number, j: number) => 0.01 * i - 0.02 * j + 0.005;
  const grid = Array.from({ length: 6 }, (_, j) => Array.from({ length: 8 }, (_, i) => plane(i, j)));

  it('matches padding when flat', () => {
    const measured = grid.slice(1, 4).map((row) => row.slice(2, 6));
    expect(extrapolateRegion(grid, region, { dx: 1, dy: 1 }, FLAT_EXTENSION)).toEqual(
      padGrid(measured, { left: 2, right: 2, front: 1, back: 2 }),
    );
  });

  it('continues a tilted plane into the edges and corners', () => {
    const scrambled = grid.map((row, j) => row.map((z, i) => (j >= 1 && j < 4 && i >= 2 && i < 6 ? z : 99)));
    extrapolateRegion(scrambled, region, { dx: 1, dy: 1 }, slope).forEach((row, j) =>
      row.forEach((z, i) => expect(z).toBeCloseTo(plane(i, j), 9)),
    );
  });

  it('builds corners from the edge row and column rather than compounding the curvature', () => {
    const bowl = (i: number, j: number) => -0.01 * (i - 12) ** 2 - 0.02 * (j - 9) ** 2;
    // Extended only towards the vertex, where the bowl flattens and the slope cap never applies
    const wide = { column: 0, row: 0, xCount: 6, yCount: 5 };
    const points = Array.from({ length: 9 }, (_, j) => Array.from({ length: 10 }, (_, i) => bowl(i, j)));
    extrapolateRegion(points, wide, { dx: 1, dy: 1 }, curvature).forEach((row, j) =>
      row.forEach((z, i) => expect(z).toBeCloseTo(bowl(i, j), 9)),
    );
  });

  it('smooths curvature noise along an edge so neighbouring rows extend alike', () => {
    const noisy = Array.from({ length: 8 }, (_, j) => [
      ...Array.from({ length: 5 }, (_, i) => 0.001 * i * i + (i === 2 ? (j % 2 ? 0.02 : -0.02) : 0)),
      0,
      0,
    ]);
    const tall = { column: 0, row: 0, xCount: 5, yCount: 8 };
    const spread = (smoothing: number) => {
      const last = extrapolateRegion(noisy, tall, { dx: 1, dy: 1 }, { ...curvature, smoothing }).map((row) => row[6]);
      return Math.max(...last) - Math.min(...last);
    };
    expect(spread(3)).toBeLessThan(spread(0) / 2);
  });
});

describe('sanitiseExtension', () => {
  it('keeps valid fields and replaces the rest', () => {
    expect(sanitiseExtension(undefined)).toEqual(DEFAULT_EXTENSION);
    expect(sanitiseExtension({ method: 'slope', easing: 'bogus', easeDistance: -4, fitPoints: { slope: 5 } })).toEqual({
      ...DEFAULT_EXTENSION,
      method: 'slope',
      fitPoints: { ...DEFAULT_EXTENSION.fitPoints, slope: 5 },
    });
  });

  it('carries an older shared easing distance over to the easing that was in use', () => {
    expect(sanitiseExtension({ easing: 'fade', easeDistance: 40 }).easeDistance).toEqual({ fade: 40, exponential: 5 });
  });

  it('defaults to curvature with exponential easing that halves every 5 mm', () => {
    expect(DEFAULT_EXTENSION).toMatchObject({ method: 'curvature', easing: 'exponential', smoothing: 2 });
    expect(DEFAULT_EXTENSION.easeDistance.exponential).toBe(5);
  });
});

describe('extending an editable mesh', () => {
  const profile: BedMeshProfile = {
    name: 'tilt',
    version: 1,
    minX: 10,
    maxX: 40,
    minY: 10,
    maxY: 30,
    xCount: 4,
    yCount: 3,
    xPps: 2,
    yPps: 2,
    algo: 'bicubic',
    tension: 0.2,
    points: Array.from({ length: 3 }, (_, j) => Array.from({ length: 4 }, (_, i) => 0.01 * i + 0.02 * j)),
  };
  const added = { left: 1, right: 1, front: 1, back: 0 };
  const mesh = createEditable(profile, 'test', { travel: null, probe: null }, []);
  const expanded = expandEditable(mesh, added, undefined, slope);

  it('fills added points with the chosen method and leaves them unedited', () => {
    expect(expanded.extension).toEqual(slope);
    expect(expanded.profile.points[0][0]).toBeCloseTo(-0.03, 9);
    expect(expanded.profile.points[2][5]).toBeCloseTo(0.06, 9);
    expect(editCounts(expanded)).toEqual({ all: 0, extended: 0, measured: 0 });
  });

  const touched = {
    ...expanded,
    profile: {
      ...expanded.profile,
      points: expanded.profile.points.map((row, j) =>
        row.map((z, i) => ((j === 0 && i === 0) || (j === 1 && i === 1) ? z + 0.5 : z)),
      ),
    },
  };

  it('keeps or overwrites edited added points when filling again', () => {
    expect(editCounts(touched)).toEqual({ all: 2, extended: 1, measured: 1 });
    const kept = reextendEditable(touched, FLAT_EXTENSION, true);
    expect(kept.profile.points[0][0]).toBe(touched.profile.points[0][0]);
    expect(kept.baseline[0][0]).toBe(touched.profile.points[1][1]);
    expect(kept.profile.points[0][2]).toBe(touched.profile.points[1][2]);
    const overwritten = reextendEditable(touched, FLAT_EXTENSION, false);
    expect(overwritten.profile.points[0][0]).toBe(touched.profile.points[1][1]);
    expect(editCounts(overwritten)).toEqual({ all: 1, extended: 0, measured: 1 });
  });

  it('reverts to the measured points, keeping edits to them', () => {
    const reverted = revertToMeasured(touched);
    expect(reverted.profile).toMatchObject({ minX: 10, maxX: 40, minY: 10, maxY: 30, xCount: 4, yCount: 3 });
    expect(reverted.measured).toEqual({ column: 0, row: 0, xCount: 4, yCount: 3 });
    expect(reverted.profile.points[0][0]).toBeCloseTo(profile.points[0][0] + 0.5, 9);
    expect(reverted.profile.points.slice(1)).toEqual(profile.points.slice(1));
    expect(editCounts(reverted)).toEqual({ all: 1, extended: 0, measured: 1 });
    expect(revertToMeasured(mesh)).toBe(mesh);
  });

  it('clears edits by scope', () => {
    expect(editCounts(clearEdits(touched, 'extended'))).toEqual({ all: 1, extended: 0, measured: 1 });
    expect(editCounts(clearEdits(touched, 'measured'))).toEqual({ all: 1, extended: 1, measured: 0 });
    expect(clearEdits(touched, 'all').profile.points).toEqual(expanded.profile.points);
  });
});
