import { describe, expect, it } from 'vitest';
import { DEFAULT_VIEW_OPTIONS, effectiveFlatAt } from './viewOptions';

describe('effectiveFlatAt', () => {
  it('starts at the zero reference, and uses the probe at home when the config sets none', () => {
    expect(DEFAULT_VIEW_OPTIONS.flatAt).toBe('reference');
    expect(effectiveFlatAt('reference', true)).toBe('reference');
    expect(effectiveFlatAt('reference', false)).toBe('home');
    expect(effectiveFlatAt('mean', false)).toBe('mean');
  });
});
