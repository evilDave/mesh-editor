import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  EMPTY_HISTORY,
  createEditable,
  exportEditables,
  importEditables,
  parseEditablesFile,
  recordEdit,
  saveEditables,
  stepHistory,
  uniqueName,
} from './editable';
import { formatMeshProfile, parseKlipperConfig } from './klipperConfig';
import { sanitiseExtension } from './extrapolate';
import { sanitiseTilt } from './tilt';

const sample = `[bed_mesh]
probe_count: 3,3

#*# <---------------------- SAVE_CONFIG ---------------------->
#*# [bed_mesh dkc_orig]
#*# version = 1
#*# points =
#*# 	-0.010000, -0.002500, -0.123750
#*# 	0.013750, -0.007500, -0.055000
#*# 	-0.015000, -0.013750, -0.066250
#*# min_x = 15.0
#*# max_x = 188.95
#*# min_y = 15.0
#*# max_y = 178.0
#*# x_count = 3
#*# y_count = 3
#*# mesh_x_pps = 2
#*# mesh_y_pps = 2
#*# algo = lagrange
#*# tension = 0.2
`;

describe('formatMeshProfile', () => {
  const [original] = parseKlipperConfig(sample).meshes;

  it('writes the SAVE_CONFIG layout Klipper uses', () => {
    const text = formatMeshProfile(original);
    expect(text.split('\n').slice(0, 4)).toEqual([
      `#*# [bed_mesh ${original.name}]`,
      '#*# version = 1',
      '#*# points =',
      `#*# \t${original.points[0].map((z) => z.toFixed(6)).join(', ')}`,
    ]);
    expect(text).toContain('#*# min_x = 15.0');
    expect(text).toContain('#*# max_x = 188.95');
  });

  it('parses back to the same mesh', () => {
    const text = `#*# <---------------------- SAVE_CONFIG ---------------------->\n${formatMeshProfile(original)}\n`;
    expect(parseKlipperConfig(text).meshes[0]).toEqual(original);
  });
});

describe('edit history', () => {
  it('undoes and redoes whole strokes', () => {
    const a = [[0]];
    const b = [[1]];
    const history = recordEdit(EMPTY_HISTORY, a);
    const undone = stepHistory(history, b, 'undo')!;
    expect(undone.points).toBe(a);
    const redone = stepHistory(undone.history, a, 'redo')!;
    expect(redone.points).toBe(b);
    expect(stepHistory(redone.history, b, 'redo')).toBeNull();
  });
});

describe('uniqueName', () => {
  it('numbers repeated names', () => {
    expect(uniqueName('default', [])).toBe('default');
    expect(uniqueName('default', ['default', 'default 2'])).toBe('default 3');
  });
});

describe('saveEditables', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('reports whether the meshes were stored', () => {
    const stored = new Map<string, string>();
    vi.stubGlobal('localStorage', { setItem: (key: string, value: string) => stored.set(key, value) });
    expect(saveEditables([])).toBe(true);
    expect(stored.size).toBe(1);
  });

  it('reports failure when storage is full or unavailable', () => {
    vi.stubGlobal('localStorage', {
      setItem: () => {
        throw new DOMException('Quota exceeded', 'QuotaExceededError');
      },
    });
    expect(saveEditables([])).toBe(false);
    vi.stubGlobal('localStorage', undefined);
    expect(saveEditables([])).toBe(false);
  });
});

describe('exporting and importing editable meshes', () => {
  const [profile] = parseKlipperConfig(sample).meshes;
  const machine = { travel: null, probe: null, home: null, zeroReference: null };
  const mesh = createEditable(profile, 'dkc_orig · printer.cfg', machine, []);
  const edited = {
    ...mesh,
    profile: { ...mesh.profile, points: mesh.profile.points.map((row) => row.map((z) => z + 1)) },
  };

  it('reads back what it exports, edits and tracking included', () => {
    expect(parseEditablesFile(exportEditables([edited]))).toEqual([edited]);
  });

  it('reads a bare array as browser storage holds it', () => {
    expect(parseEditablesFile(JSON.stringify([edited]))).toEqual([edited]);
  });

  it('skips meshes whose points or tracking do not match their counts, or that lack tracking', () => {
    // eslint-disable-next-line @typescript-eslint/no-unused-vars -- dropped to make a mesh without tracking
    const { measured, ...untracked } = mesh;
    const broken = [
      { ...mesh, id: 'points', profile: { ...mesh.profile, xCount: 4 } },
      { ...mesh, id: 'baseline', baseline: mesh.baseline.slice(1) },
      { ...mesh, id: 'region', measured: { ...mesh.measured, xCount: mesh.profile.xCount + 1 } },
      { ...untracked, id: 'untracked' },
      { ...mesh, id: 'machine', machine: null },
    ];
    expect(parseEditablesFile(JSON.stringify([...broken, mesh])).map((m) => m.id)).toEqual([mesh.id]);
  });

  it('puts settings that are out of range back to their defaults', () => {
    const [read] = parseEditablesFile(JSON.stringify([{ ...mesh, extension: { smoothing: -1 }, tilt: null }]));
    expect(read.extension).toEqual(sanitiseExtension(undefined));
    expect(read.tilt).toEqual(sanitiseTilt(undefined));
  });

  it('explains files it cannot use', () => {
    expect(() => parseEditablesFile('[bed_mesh]')).toThrow('not a JSON file');
    expect(() => parseEditablesFile('{"meshes": []}')).toThrow('not an editable mesh export');
    expect(() => parseEditablesFile(exportEditables([]))).toThrow('no editable meshes');
  });

  it('gives imported meshes new ids and names that are not taken', () => {
    const imported = importEditables([mesh, mesh], [mesh]);
    expect(imported.map((m) => m.profile.name)).toEqual(['dkc_orig 2', 'dkc_orig 3']);
    expect(new Set([mesh.id, ...imported.map((m) => m.id)]).size).toBe(3);
    expect(imported[0].profile.points).toEqual(mesh.profile.points);
  });
});
