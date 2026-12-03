import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_LINE_WIDTH_MM,
  fractionOutside,
  parseFirstLayer,
  readFirstLayer,
  readSlicerBed,
  simplifyLayer,
  slicerBed,
  type FirstLayer,
} from './gcode';

const gcode = (...lines: string[]) => lines.join('\n');

const allPoints = (layer: FirstLayer | null) => layer?.paths.map((path) => path.points) ?? [];

describe('parseFirstLayer', () => {
  it('collects extruding moves into paths and ignores travel', () => {
    const layer = parseFirstLayer(
      gcode('G90', 'M83', 'G1 Z0.2', 'G1 X10 Y10', 'G1 X20 Y10 E1', 'G1 X20 Y20 E1', 'G0 X50 Y50', 'G1 X60 Y50 E1'),
    );
    expect(layer?.z).toBe(0.2);
    expect(allPoints(layer)).toEqual([
      [10, 10, 20, 10, 20, 20],
      [50, 50, 60, 50],
    ]);
    expect(layer?.length).toBe(30);
    expect(layer?.bounds).toEqual({ minX: 10, maxX: 60, minY: 10, maxY: 50 });
  });

  it('stops at the first extruding move above the first layer', () => {
    const layer = parseFirstLayer(
      gcode('M83', 'G1 X0 Y0 Z0.2', 'G1 X10 E1', 'G1 Z0.6', 'G1 X0 Y0', 'G1 Z0.4', 'G1 X10 Y10 E1'),
    );
    expect(allPoints(layer)).toEqual([[0, 0, 10, 0]]);
  });

  it('keeps going through a Z hop, which only travels', () => {
    const layer = parseFirstLayer(
      gcode('M83', 'G1 X0 Y0 Z0.2', 'G1 X10 E1', 'G1 Z0.6', 'G1 X20', 'G1 Z0.2', 'G1 X30 E1'),
    );
    expect(allPoints(layer)).toEqual([
      [0, 0, 10, 0],
      [20, 0, 30, 0],
    ]);
  });

  it('works out extrusion from absolute E, and resets it with G92', () => {
    const layer = parseFirstLayer(
      gcode('M82', 'G1 X0 Y0 Z0.2', 'G1 X10 E5', 'G1 X20 E4', 'G92 E0', 'G1 X30 E0.5', 'G1 X40 E0.5'),
    );
    // E5 → E4 is a retraction while moving, which does not print
    expect(allPoints(layer)).toEqual([
      [0, 0, 10, 0],
      [20, 0, 30, 0],
    ]);
  });

  it('treats E as relative under G91, as Klipper does', () => {
    const layer = parseFirstLayer(gcode('M82', 'G1 X0 Y0 Z0.2', 'G91', 'G1 X10 E1', 'G1 X10 E1'));
    expect(allPoints(layer)).toEqual([[0, 0, 10, 0, 20, 0]]);
  });

  it('applies G92 offsets to X and Y', () => {
    const layer = parseFirstLayer(gcode('M83', 'G1 X10 Y10 Z0.2', 'G92 X0 Y0', 'G1 X5 Y0 E1'));
    expect(allPoints(layer)).toEqual([[10, 10, 15, 10]]);
  });

  it('converts inches after G20', () => {
    const layer = parseFirstLayer(gcode('G20', 'M83', 'G1 X0 Y0 Z0.01', 'G1 X1 E0.1'));
    expect(allPoints(layer)).toEqual([[0, 0, 25.4, 0]]);
    expect(layer?.z).toBeCloseTo(0.254);
  });

  it('skips extrusion from a position that is not known yet, or no longer known after homing', () => {
    const layer = parseFirstLayer(
      gcode('M83', 'G1 X10 E1', 'G1 Y0 Z0.2', 'G1 X20 E1', 'G28', 'G1 X30 E1', 'G1 Y5 E1', 'G1 X40 E1'),
    );
    // X30 is known after homing, but Y and Z are not until G1 Y5 and the Z from before homing is lost
    expect(allPoints(layer)).toEqual([[10, 0, 20, 0]]);
  });

  it('takes line widths from ;WIDTH: lines, to the nearest 0.01 mm, and starts a new path when the width changes', () => {
    const layer = parseFirstLayer(
      gcode('M83', 'G1 X0 Y0 Z0.2', 'G1 X10 E1', ';WIDTH:0.4213', 'G1 X20 E1', 'G1 X30 E1 ; WIDTH:0.9 is just a note'),
    );
    expect(layer?.paths.map((path) => path.width)).toEqual([DEFAULT_LINE_WIDTH_MM, 0.42]);
    expect(parseFirstLayer(gcode('M83', 'G1 X0 Y0 Z0.2', ';WIDTH:0.426', 'G1 X10 E1'))?.paths[0].width).toBe(0.43);
    expect(allPoints(layer)).toEqual([
      [0, 0, 10, 0],
      [10, 0, 20, 0, 30, 0],
    ]);
  });

  it('draws arcs given by I and J through their centre', () => {
    // Anticlockwise half circle of radius 10 about (10, 0)
    const layer = parseFirstLayer(gcode('M83', 'G1 X0 Y0 Z0.2', 'G3 X20 Y0 I10 J0 E1'));
    const [points] = allPoints(layer);
    expect(points.slice(-2)).toEqual([20, 0]);
    for (let k = 0; k < points.length; k += 2) {
      expect(Math.hypot(points[k] - 10, points[k + 1])).toBeCloseTo(10);
      expect(points[k + 1]).toBeLessThanOrEqual(1e-9);
    }
    expect(layer?.length).toBeCloseTo(Math.PI * 10, 1);
  });

  it('draws clockwise arcs the other way round', () => {
    const layer = parseFirstLayer(gcode('M83', 'G1 X0 Y0 Z0.2', 'G2 X20 Y0 I10 J0 E1'));
    const [points] = allPoints(layer);
    for (let k = 2; k < points.length - 2; k += 2) expect(points[k + 1]).toBeGreaterThan(0);
  });

  it('draws arcs given by R, taking the shorter arc for a positive R', () => {
    const layer = parseFirstLayer(gcode('M83', 'G1 X0 Y0 Z0.2', 'G2 X10 Y10 R10 E1'));
    const [points] = allPoints(layer);
    // Clockwise quarter circle about (10, 0)
    for (let k = 0; k < points.length; k += 2) expect(Math.hypot(points[k] - 10, points[k + 1])).toBeCloseTo(10);
    expect(layer?.length).toBeCloseTo((Math.PI * 10) / 2, 1);
  });

  it('returns null when nothing is extruded', () => {
    expect(parseFirstLayer(gcode('G28', 'G1 X10 Y10 Z5', 'M104 S200'))).toBeNull();
  });

  it('reads the sample test print, which OrcaSlicer sliced as a single 0.2 mm layer', () => {
    const layer = parseFirstLayer(readFileSync(new URL('../../samples/bed-level-test.gcode', import.meta.url), 'utf8'));
    expect(layer?.z).toBe(0.2);
    for (const { width } of layer?.paths ?? []) expect(width).toBeCloseTo(0.43, 1);
    // The skirt runs about 2 mm outside the objects' outline, which reaches from (6, 4) to (226, 224)
    expect(layer?.bounds.minX).toBeGreaterThan(3);
    expect(layer?.bounds.maxX).toBeLessThan(229);
    expect(layer?.bounds.minY).toBeGreaterThan(1);
    expect(layer?.bounds.maxY).toBeLessThan(227);
  });
});

describe('readFirstLayer', () => {
  it('reads a file in pieces and gives the same layer as parsing the whole text', async () => {
    const text = gcode('M83', 'G1 X0 Y0 Z0.2', ...Array.from({ length: 5000 }, (_, k) => `G1 X${k + 1} E0.1`));
    await expect(readFirstLayer(new Blob([text]))).resolves.toEqual(parseFirstLayer(text));
  });

  it('refuses binary G-code and files without extrusion', async () => {
    await expect(readFirstLayer(new Blob(['GCDE\u0001\u0000']))).rejects.toThrow(/binary/);
    await expect(readFirstLayer(new Blob(['G28\nG1 Z5\n']))).rejects.toThrow(/no extruding moves/);
  });
});

describe('fractionOutside', () => {
  const layer = parseFirstLayer(gcode('M83', 'G1 X0 Y0 Z0.2', 'G1 X40 E1', 'G0 X0 Y10', 'G1 X0 Y30 E1'))!;

  it('measures the share of path length outside the rectangle', () => {
    // 10 of the 40 mm line and 10 of the 20 mm line lie outside
    expect(fractionOutside(layer, { minX: 0, maxX: 30, minY: 0, maxY: 20 })).toBeCloseTo(20 / 60);
  });

  it('is 0 for a rectangle around everything and 1 for one that misses it', () => {
    expect(fractionOutside(layer, { minX: -1, maxX: 50, minY: -1, maxY: 50 })).toBe(0);
    expect(fractionOutside(layer, { minX: 100, maxX: 200, minY: 100, maxY: 200 })).toBe(1);
  });
});

describe('simplifyLayer', () => {
  const layer = (points: number[]): FirstLayer => ({
    z: 0.2,
    paths: [{ width: 0.4, points }],
    bounds: { minX: 0, maxX: 0, minY: 0, maxY: 0 },
    length: 0,
  });

  it('drops points that barely move the line and keeps corners', () => {
    const simplified = simplifyLayer(layer([0, 0, 5, 0.01, 10, 0, 10, 10]), 0.05);
    expect(simplified.paths[0].points).toEqual([0, 0, 10, 0, 10, 10]);
  });

  it('keeps a line that doubles back on itself', () => {
    expect(simplifyLayer(layer([0, 0, 10, 0, 0, 0]), 0.05).paths[0].points).toEqual([0, 0, 10, 0, 0, 0]);
  });

  it('keeps the sample within the tolerance of where it was while dropping a third of its points', () => {
    const sample = parseFirstLayer(
      readFileSync(new URL('../../samples/bed-level-test.gcode', import.meta.url), 'utf8'),
    )!;
    const count = (l: FirstLayer) => l.paths.reduce((n, path) => n + path.points.length, 0);
    const simplified = simplifyLayer(sample);
    expect(count(simplified)).toBeLessThan(count(sample) * 0.7);
    expect(simplified.length).toBe(sample.length);
  });
});

describe('slicerBed', () => {
  it('reads OrcaSlicer and PrusaSlicer bed settings as a rectangle', () => {
    expect(slicerBed('; printable_area = 0x0,232x0,232x228,0x228')).toEqual({ minX: 0, maxX: 232, minY: 0, maxY: 228 });
    expect(slicerBed('; foo = 1\n; bed_shape = -5x-5,245x-5,245x245,-5x245\n')).toEqual({
      minX: -5,
      maxX: 245,
      minY: -5,
      maxY: 245,
    });
  });

  it('is null when there is no usable shape', () => {
    expect(slicerBed('G1 X10\n; printable_height = 250')).toBeNull();
    expect(slicerBed('; bed_shape = 0x0,0x0')).toBeNull();
  });

  it('finds the bed at the end of the sample', async () => {
    const text = readFileSync(new URL('../../samples/bed-level-test.gcode', import.meta.url), 'utf8');
    await expect(readSlicerBed(new Blob([text]))).resolves.toEqual({ minX: 0, maxX: 232, minY: 0, maxY: 228 });
  });
});
