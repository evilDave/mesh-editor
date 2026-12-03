import { describe, expect, it } from 'vitest';
import { createLoadedFile, listMeshes, resolveMachine, withSetBed, zeroReferenceHeight } from './library';

const MESH = [
  '#*# <---------------------- SAVE_CONFIG ---------------------->',
  '#*# [bed_mesh default]',
  '#*# version = 1',
  '#*# points =',
  '#*# \t0.0, 0.1, 0.2',
  '#*# \t0.1, 0.2, 0.3',
  '#*# \t0.2, 0.3, 0.4',
  '#*# min_x = 10.0',
  '#*# max_x = 110.0',
  '#*# min_y = 20.0',
  '#*# max_y = 120.0',
  '#*# x_count = 3',
  '#*# y_count = 3',
  '#*# mesh_x_pps = 2',
  '#*# mesh_y_pps = 2',
  '#*# algo = lagrange',
  '#*# tension = 0.2',
].join('\n');

const file = (name: string, content: string) => createLoadedFile({ name, lastModified: 0, content });

describe('resolveMachine zero reference', () => {
  it("prefers the mesh's own file, then the first other file that sets it", () => {
    const own = file('own.cfg', `[bed_mesh]\nzero_reference_position: 60, 70\n${MESH}`);
    const bare = file('bare.cfg', MESH);
    const other = file('other.cfg', '[bed_mesh]\nzero_reference_position: 50, 40\n');

    const fromOwn = resolveMachine(listMeshes([own])[0], [other, own]);
    expect(fromOwn).toMatchObject({ zeroReference: { x: 60, y: 70 }, zeroReferenceSource: 'own file' });

    const fromOther = resolveMachine(listMeshes([bare])[0], [bare, other]);
    expect(fromOther).toMatchObject({ zeroReference: { x: 50, y: 40 }, zeroReferenceSource: 'fallback file' });
    expect(fromOther.zeroReferenceFrom).toBe(other);

    const none = resolveMachine(listMeshes([bare])[0], [bare]);
    expect(none).toMatchObject({ zeroReference: null, zeroReferenceSource: 'none' });
  });
});

describe('zeroReferenceHeight', () => {
  const profile = file('mesh.cfg', MESH).config.meshes[0];

  it('is the height at a probe point', () => {
    expect(zeroReferenceHeight(profile, { x: 60, y: 70 })).toBeCloseTo(0.2, 9);
    expect(zeroReferenceHeight(profile, { x: 10, y: 20 })).toBeCloseTo(0, 9);
  });

  it('interpolates between probe points', () => {
    // The mesh is the plane z = 0.002 (x - 10) + 0.002 (y - 20), which both interpolations reproduce
    expect(zeroReferenceHeight(profile, { x: 35, y: 95 })).toBeCloseTo(0.2, 9);
  });

  it('counts points on the edge as inside, and is null outside the mesh', () => {
    expect(zeroReferenceHeight(profile, { x: 110.005, y: 120 })).toBeCloseTo(0.4, 6);
    expect(zeroReferenceHeight(profile, { x: 5, y: 70 })).toBeNull();
    expect(zeroReferenceHeight(profile, { x: 60, y: 121 })).toBeNull();
  });
});

describe('resolveMachine travel and bed', () => {
  const steppers = '[stepper_x]\nposition_max: 248\n[stepper_y]\nposition_max: 228\n';

  it('takes the bed to be the travel limits until one is set in the app', () => {
    const [entry] = listMeshes([file('printer.cfg', `${steppers}${MESH}`)]);
    const machine = resolveMachine(entry, [entry.file]);
    expect(machine.travel).toEqual({ minX: 0, maxX: 248, minY: 0, maxY: 228 });
    expect(machine.bed).toEqual(machine.travel);
    expect(machine.bedSource).toBe('own file');

    const bed = { minX: 0, maxX: 232, minY: 0, maxY: 228 };
    const set = withSetBed(machine, bed);
    expect(set.bed).toEqual(bed);
    expect(set.bedSource).toBe('set in app');
    expect(set.travel).toEqual(machine.travel);
    expect(withSetBed(machine, undefined)).toBe(machine);
  });
});
