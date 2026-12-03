import { describe, expect, it } from 'vitest';
import { applyBrush, brushReaches, brushTouches, brushWeight, type BrushSettings } from './brush';
import type { BedMeshProfile } from './klipperConfig';

const profile: BedMeshProfile = {
  name: 'flat',
  version: 1,
  points: [
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
  ],
  minX: 0,
  maxX: 100,
  minY: 0,
  maxY: 100,
  xCount: 3,
  yCount: 3,
  xPps: 2,
  yPps: 2,
  algo: 'lagrange',
  tension: 0.2,
};

describe('brushWeight', () => {
  const at = (falloff: number) => (distance: number) => brushWeight(distance, { radius: 20, strength: 0.1, falloff });

  it('tapers from full strength at the centre to zero at the edge for every falloff', () => {
    for (const falloff of [0, 0.25, 0.5, 0.75, 1]) {
      const weight = at(falloff);
      expect(weight(0)).toBe(1);
      expect(weight(20)).toBe(0);
      const samples = [1, 5, 10, 15, 19].map(weight);
      samples.forEach((w) => {
        expect(w).toBeGreaterThan(0);
        expect(w).toBeLessThan(1);
      });
      samples.slice(1).forEach((w, i) => expect(w).toBeLessThan(samples[i]));
    }
  });

  it('is a bell at 50%, broad at 0% and peaked at 100%', () => {
    expect(at(0.5)(10)).toBeCloseTo(0.5);
    expect(at(0)(10)).toBeGreaterThan(0.95);
    expect(at(1)(10)).toBeLessThan(0.1);
  });
});

describe('brushReaches', () => {
  const brush: BrushSettings = { radius: 10, strength: 0.1, falloff: 0.5 };

  it('reaches the mesh while any part of the brush overlaps it', () => {
    expect(brushReaches(50, 50, profile, brush)).toBe(true);
    expect(brushReaches(-9, 50, profile, brush)).toBe(true);
    expect(brushReaches(-11, 50, profile, brush)).toBe(false);
    expect(brushReaches(-7, -7, profile, brush)).toBe(true);
    expect(brushReaches(-8, -8, profile, brush)).toBe(false);
  });

  it('nudges an edge point by the faintest part of the falloff', () => {
    const points = applyBrush(profile, -9.5, 0, 0.1, brush);
    expect(points[0][0]).toBeGreaterThan(0);
    expect(points[0][0]).toBeCloseTo(0.000725, 6);
  });
});

describe('applyBrush', () => {
  const brush: BrushSettings = { radius: 60, strength: 0.1, falloff: 1 };

  it('moves points by the weighted amount, most at the centre', () => {
    const points = applyBrush(profile, 50, 50, -0.1, brush);
    expect(points[1][1]).toBeCloseTo(-0.1);
    expect(points[1][0]).toBeLessThan(0);
    expect(points[1][0]).toBeGreaterThan(-0.1);
    expect(points[0][0]).toBe(0);
  });

  it('returns the original points when no probe point is under the brush', () => {
    const small: BrushSettings = { radius: 5, strength: 0.1, falloff: 0.5 };
    expect(brushTouches(profile, 25, 25, small)).toBe(false);
    expect(applyBrush(profile, 25, 25, 0.1, small)).toBe(profile.points);
  });
});
