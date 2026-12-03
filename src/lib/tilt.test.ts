import { describe, expect, it } from 'vitest';
import {
  DEFAULT_TILT,
  amountIn,
  fitTilt,
  lineAcross,
  moveLine,
  offsetFrom,
  risingSide,
  sanitiseTilt,
  tiltAt,
  tiltHandle,
  tiltTargetAt,
  withRise,
  withUnit,
  type TiltSettings,
} from './tilt';
import {
  createEditable,
  editCounts,
  expandEditable,
  originalProfile,
  pointMarks,
  retiltEditable,
  untiltedProfile,
} from './editable';
import type { BedMeshProfile, Rect } from './klipperConfig';

const bed: Rect = { minX: 0, maxX: 248, minY: 0, maxY: 228 };
const enabled = (changes: Partial<TiltSettings> = {}) => fitTilt({ ...DEFAULT_TILT, enabled: true, ...changes }, bed);

describe('tilt geometry', () => {
  it('raises the right of the bed by the mm amount when tilted anticlockwise about the Y axis', () => {
    const tilt = enabled();
    expect(tilt.reach).toBeCloseTo(248);
    expect(tiltAt(tilt, 248, 50)).toBeCloseTo(0.1);
    expect(tiltAt(tilt, 124, 200)).toBeCloseTo(0.05);
    expect(tiltAt(tilt, 0, 100)).toBeCloseTo(0);
    expect(risingSide(tilt)).toBe('right');
  });

  it('lowers the right when clockwise', () => {
    const tilt = enabled({ direction: 'clockwise' });
    expect(tiltAt(tilt, 248, 0)).toBeCloseTo(-0.1);
    expect(risingSide(tilt)).toBe('left');
  });

  it('raises the back for the X axis preset', () => {
    const tilt = enabled({ preset: 'x-axis' });
    expect(tiltAt(tilt, 100, 228)).toBeCloseTo(0.1);
    expect(risingSide(tilt)).toBe('back');
  });

  it('measures offsets to the right of the line, looking from its start', () => {
    const line = { x0: 0, y0: 0, x1: 0, y1: 10 };
    expect(offsetFrom(line, 5, 3)).toBeCloseTo(5);
    expect(offsetFrom(line, -2, 3)).toBeCloseTo(-2);
  });

  it('places the handle midway along the far edge, preferring the right of a centreline', () => {
    expect(tiltHandle(enabled().line, bed)).toEqual({ x: 248, y: 114, offset: 248 });
    const centre = tiltHandle(enabled({ preset: 'centre-front-back' }).line, bed)!;
    expect(centre.x).toBe(248);
    expect(centre.offset).toBeCloseTo(124);
  });

  it('keeps the same tilt when switching units', () => {
    const tilt = enabled();
    const degrees = withUnit(tilt, 'degrees');
    expect(degrees.amount).toBeCloseTo((Math.atan(0.1 / 248) * 180) / Math.PI);
    expect(tiltAt(degrees, 248, 0)).toBeCloseTo(0.1, 9);
    expect(amountIn(degrees, 'mm')).toBeCloseTo(0.1, 9);
  });

  it('reverses the direction when the handle is dragged past level', () => {
    const tilt = enabled();
    const handle = tiltHandle(tilt.line, bed)!;
    const lowered = withRise(tilt, -0.15, handle);
    expect(lowered.direction).toBe('clockwise');
    expect(lowered.amount).toBeCloseTo(0.15);
    expect(tiltAt(lowered, handle.x, handle.y)).toBeCloseTo(-0.15);
  });

  it('extends a short line across an area', () => {
    const across = lineAcross({ x0: 10, y0: 10, x1: 20, y1: 20 }, { minX: 0, maxX: 100, minY: 0, maxY: 50 })!;
    expect(across).toEqual({ x0: 0, y0: 0, x1: 50, y1: 50 });
  });

  it('stops a moved line at the edge of the area', () => {
    expect(moveLine({ x0: 0, y0: 0, x1: 0, y1: 228 }, -5, 10, bed)).toEqual({ x0: 0, y0: 0, x1: 0, y1: 228 });
    expect(moveLine({ x0: 10, y0: 0, x1: 10, y1: 200 }, 5, 50, bed)).toEqual({ x0: 15, y0: 28, x1: 15, y1: 228 });
  });

  it('picks the end over the line when both are under the pointer', () => {
    const start = { x: 0, y: 0 };
    const end = { x: 100, y: 0 };
    expect(tiltTargetAt({ x: 98, y: 2 }, start, end, null)).toBe('end');
    expect(tiltTargetAt({ x: 50, y: 4 }, start, end, null)).toBe('line');
    expect(tiltTargetAt({ x: 50, y: 20 }, start, end, null)).toBeNull();
  });

  it('falls back to defaults for stored settings it cannot use', () => {
    expect(sanitiseTilt(undefined)).toEqual(DEFAULT_TILT);
    expect(sanitiseTilt({ enabled: true, unit: 'mm', amount: 9 }).amount).toBe(1);
  });
});

const profile = (points: number[][]): BedMeshProfile => ({
  name: 'test',
  version: 1,
  points,
  xCount: points[0].length,
  yCount: points.length,
  minX: 0,
  maxX: 100 * (points[0].length - 1),
  minY: 0,
  maxY: 100 * (points.length - 1),
  xPps: 0,
  yPps: 0,
  algo: 'lagrange',
  tension: 0.2,
});

describe('retiltEditable', () => {
  const machine = { travel: null, probe: null, home: null, zeroReference: null };
  const flat = () =>
    createEditable(
      profile([
        [0, 0, 0],
        [0, 0, 0],
        [0, 0, 0],
      ]),
      'test',
      machine,
      [],
    );
  const meshBed: Rect = { minX: 0, maxX: 200, minY: 0, maxY: 200 };
  const tilt = fitTilt({ ...DEFAULT_TILT, enabled: true, amount: 0.2 }, meshBed);

  it('tilts every point without marking any as edited', () => {
    const tilted = retiltEditable(flat(), tilt);
    expect(tilted.profile.points[0].map((z) => Number(z.toFixed(6)))).toEqual([0, 0.1, 0.2]);
    expect(editCounts(tilted).all).toBe(0);
  });

  it('keeps hand edits as offsets when the tilt changes, and removes the tilt cleanly', () => {
    const mesh = retiltEditable(flat(), tilt);
    mesh.profile.points[1][1] += 0.05;
    const steeper = retiltEditable(mesh, { ...tilt, amount: 0.4 });
    expect(steeper.profile.points[1][1]).toBeCloseTo(0.25);
    expect(pointMarks(steeper)[1][1].edited).toBe(true);
    expect(untiltedProfile(steeper).points[1][1]).toBeCloseTo(0.05);
    expect(untiltedProfile(steeper).points[0][2]).toBeCloseTo(0);
  });

  it('fills added points again from the tilted measured points', () => {
    const expanded = expandEditable(flat(), { left: 0, right: 1, front: 0, back: 0 });
    const tilted = retiltEditable(
      expanded,
      fitTilt(
        { ...DEFAULT_TILT, enabled: true, amount: 0.2, preset: 'custom', line: { x0: 0, y0: 0, x1: 0, y1: 200 } },
        meshBed,
      ),
    );
    const marks = pointMarks(tilted);
    expect(marks[0][3].added).toBe(true);
    expect(marks[0][3].edited).toBe(false);
    expect(tilted.profile.points[0][2]).toBeCloseTo(0.2);
    expect(tilted.profile.points[0][3]).toBeGreaterThan(0.2);
  });

  it('recovers the measured points as they were before tilting, extending and editing', () => {
    const measured = createEditable(
      profile([
        [0, 0.01, 0.02],
        [0.03, 0.04, 0.05],
        [0.06, 0.07, 0.08],
      ]),
      'test',
      machine,
      [],
    );
    const expanded = expandEditable(measured, { left: 1, right: 0, front: 0, back: 1 });
    const tilted = retiltEditable(expanded, fitTilt({ ...DEFAULT_TILT, enabled: true, amount: 0.3 }, meshBed));
    tilted.profile.points[1][2] += 0.05;
    const original = originalProfile(tilted);
    expect([original.xCount, original.yCount, original.minX, original.maxX, original.minY, original.maxY]).toEqual([
      3, 3, 0, 200, 0, 200,
    ]);
    original.points.flat().forEach((z, k) => expect(z).toBeCloseTo(measured.profile.points.flat()[k]));
  });
});
