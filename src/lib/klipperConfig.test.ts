import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseKlipperConfig, type BedMeshProfile } from './klipperConfig';
import { interpolatedGrid } from './interpolate';
import { computeStats } from './meshStats';
import { homeProbePoint } from './library';

const sample = readFileSync(new URL('./__fixtures__/printer.cfg', import.meta.url), 'utf8');

describe('parseKlipperConfig', () => {
  const config = parseKlipperConfig(sample);

  it('finds every saved mesh profile in file order', () => {
    expect(config.meshes.map((m) => m.name)).toEqual(['dkc_orig', 'dkc (bak)', 'dkc']);
    expect(config.warnings).toEqual([]);
  });

  it('reads mesh parameters regardless of option order', () => {
    const dkc = config.meshes.find((m) => m.name === 'dkc')!;
    expect(dkc).toMatchObject({ xCount: 17, yCount: 17, xPps: 3, yPps: 3, algo: 'bicubic', minX: 2, maxX: 213.36 });
    expect(dkc.points).toHaveLength(17);
    expect(dkc.points[0][0]).toBe(0.2195);
    expect(dkc.points[16][16]).toBe(0.108);
  });

  it('extracts bed limits and probe offsets, keeping main config values not overridden by SAVE_CONFIG', () => {
    expect(config.machine.travel).toEqual({ minX: 0, maxX: 248, minY: 0, maxY: 228 });
    expect(config.machine.probe).toEqual({ section: 'bltouch', xOffset: -34.5, yOffset: -39, zOffset: 2.03 });
    expect(config.sections.extruder.control).toBe('pid');
    expect(config.sections.extruder.pressure_advance).toBe('0.035');
  });

  it('reads the home position, preferring safe_z_home over the X and Y endstops', () => {
    expect(config.machine.home).toEqual({ x: 124, y: 116, section: 'safe_z_home' });
    const endstops = parseKlipperConfig('[stepper_x]\nposition_endstop: 5\n[stepper_y]\nposition_endstop: 230\n');
    expect(endstops.machine.home).toEqual({ x: 5, y: 230, section: 'endstops' });
    expect(parseKlipperConfig('[printer]\nkinematics: cartesian\n').machine.home).toBeNull();
  });

  it('reads [bed_mesh] zero_reference_position', () => {
    expect(config.machine.zeroReference).toBeNull();
    const withReference = parseKlipperConfig('[bed_mesh]\nmesh_min: 2,2\nzero_reference_position: 117.5, 109\n');
    expect(withReference.machine.zeroReference).toEqual({ x: 117.5, y: 109 });
    expect(parseKlipperConfig('[bed_mesh]\nzero_reference_position: 117.5\n').machine.zeroReference).toBeNull();
    expect(parseKlipperConfig('[bed_mesh]\nzero_reference_position: a, 3\n').machine.zeroReference).toBeNull();
  });

  it('places the probe at the home position plus its offsets', () => {
    expect(homeProbePoint({ home: config.machine.home ?? null, probe: config.machine.probe })).toEqual({
      x: 89.5,
      y: 77,
    });
    expect(homeProbePoint({ home: config.machine.home ?? null, probe: null })).toBeNull();
  });

  it.each([
    'probe',
    'bltouch',
    'smart_effector',
    'dockable_probe',
    'load_cell_probe',
    'beacon',
    'cartographer',
    'scanner',
    'idm',
    'probe_eddy_current',
    'probe_eddy_current btt_eddy',
    'probe_eddy_ng',
    'probe_eddy_ng btt_eddy',
  ])('reads the probe offsets from [%s]', (section) => {
    const parsed = parseKlipperConfig(
      `[stepper_x]\nposition_max: 235\n[stepper_y]\nposition_max: 235\n[${section}]\nx_offset: -20.5\ny_offset: 12\nz_offset: 1.5\n`,
    );
    expect(parsed.machine.probe).toEqual({ section, xOffset: -20.5, yOffset: 12, zOffset: 1.5 });
  });

  it.each(['probe_eddy_current_tool', 'probe_extra', 'my_probe'])('does not treat [%s] as a probe', (section) => {
    expect(parseKlipperConfig(`[${section}]\nx_offset: 5\ny_offset: 5\n`).machine.probe).toBeNull();
  });

  it('reports malformed meshes as warnings', () => {
    const broken = parseKlipperConfig(
      '#*# <---------------------- SAVE_CONFIG ---------------------->\n#*# [bed_mesh bad]\n#*# points =\n#*# \t1, 2\n#*# x_count = 3\n#*# y_count = 1\n#*# min_x = 0\n#*# max_x = 1\n#*# min_y = 0\n#*# max_y = 1\n',
    );
    expect(broken.meshes).toEqual([]);
    expect(broken.warnings[0]).toMatch(/bad/);
  });
});

describe('interpolatedGrid', () => {
  const config = parseKlipperConfig(sample);

  it('keeps probed values at probed positions (bicubic)', () => {
    const dkc = config.meshes.find((m) => m.name === 'dkc')!;
    const grid = interpolatedGrid(dkc);
    expect(grid.xCount).toBe(65);
    expect(grid.yCount).toBe(65);
    expect(grid.values[4][8]).toBe(dkc.points[1][2]);
  });

  it('keeps probed values at probed positions (lagrange)', () => {
    const orig = config.meshes.find((m) => m.name === 'dkc_orig')!;
    const grid = interpolatedGrid(orig);
    expect(grid.xCount).toBe(16);
    expect(grid.values[15][15]).toBe(orig.points[5][5]);
  });

  it('leaves a flat mesh flat', () => {
    const flat: BedMeshProfile = {
      name: 'flat',
      version: 1,
      points: Array.from({ length: 5 }, () => Array(5).fill(0.1)),
      minX: 0,
      maxX: 100,
      minY: 0,
      maxY: 100,
      xCount: 5,
      yCount: 5,
      xPps: 2,
      yPps: 2,
      algo: 'bicubic',
      tension: 0.2,
    };
    const stats = computeStats(interpolatedGrid(flat));
    expect(stats.min.z).toBeCloseTo(0.1);
    expect(stats.max.z).toBeCloseTo(0.1);
  });
});
