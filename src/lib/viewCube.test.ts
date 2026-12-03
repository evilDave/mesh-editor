import { describe, expect, it } from 'vitest';
import { viewCubeFacets } from './viewCube';

describe('viewCubeFacets', () => {
  const facets = viewCubeFacets(80, 12, 24);
  const count = (kind: string) => facets.filter((f) => f.kind === kind).length;

  it('has a flat for every face, edge and corner', () => {
    expect(facets).toHaveLength(26);
    expect([count('face'), count('edge'), count('corner')]).toEqual([6, 12, 8]);
  });

  it('gives faces and edges four sides and corners three when the corner cut is twice the edge cut', () => {
    for (const facet of facets) {
      expect(facet.outline).toHaveLength({ face: 4, edge: 4, corner: 3 }[facet.kind]);
    }
  });

  it('leaves no corner flats when the corner cut is too shallow to reach past the edge flats', () => {
    expect(viewCubeFacets(80, 12, 17).filter((f) => f.kind === 'corner')).toHaveLength(0);
  });

  it('cuts into the faces, giving corners six sides, when the corner cut is deeper', () => {
    const deep = viewCubeFacets(80, 12, 30);
    expect(deep.filter((f) => f.kind === 'face' && f.outline.length === 8)).toHaveLength(6);
    expect(deep.filter((f) => f.kind === 'corner' && f.outline.length === 6)).toHaveLength(8);
  });

  it('keeps every outline inside the cube', () => {
    for (const { centre, right, up, outline } of facets) {
      for (const [x, y] of outline) {
        for (let i = 0; i < 3; i++) {
          expect(Math.abs(centre[i] + right[i] * x + up[i] * y)).toBeLessThanOrEqual(40 + 1e-9);
        }
      }
    }
  });

  it('turns the front face so its up is +Z and its right is +X', () => {
    const front = facets.find((f) => f.direction.join() === '0,-1,0');
    expect(front?.up).toEqual([0, 0, 1]);
    expect(front?.right.map((n) => n + 0)).toEqual([1, 0, 0]);
  });
});
