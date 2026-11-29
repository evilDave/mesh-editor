import { describe, expect, it } from 'vitest';
import { EMPTY_HISTORY, recordEdit, stepHistory, uniqueName } from './editable';
import { formatMeshProfile, parseKlipperConfig } from './klipperConfig';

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
