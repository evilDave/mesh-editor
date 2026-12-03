// The view cube's shape: a cube with its edges and corners cut off, so every face, edge and corner has a flat of its
// own to click. Each flat is found by clipping a large square in its plane against every other flat's plane.

export type Vec3 = [number, number, number];
export type FacetKind = 'face' | 'edge' | 'corner';

export interface Facet {
  kind: FacetKind;
  /** Which way the flat faces, in bed coordinates (X/Y with Z up, front at -Y), with components of -1, 0 or 1 */
  direction: Vec3;
  /** The flat's centre, its right and up directions (unit length), and its outline in those directions */
  centre: Vec3;
  right: Vec3;
  up: Vec3;
  outline: [number, number][];
}

const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const scale = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s];
const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const unit = (a: Vec3) => scale(a, 1 / Math.sqrt(dot(a, a)));

/** Every direction with components of -1, 0 or 1, except none at all: 6 faces, 12 edges and 8 corners */
export function cubeDirections(): Vec3[] {
  const values = [-1, 0, 1];
  return values
    .flatMap((x) => values.flatMap((y) => values.map((z): Vec3 => [x, y, z])))
    .filter((d) => d.some((n) => n !== 0));
}

function kindOf(direction: Vec3): FacetKind {
  const count = direction.filter((n) => n !== 0).length;
  return count === 1 ? 'face' : count === 2 ? 'edge' : 'corner';
}

// Right and up for a flat, chosen so text on the side faces stands upright and the top reads with X across
function frameOf(direction: Vec3): { right: Vec3; up: Vec3 } {
  const normal = unit(direction);
  if (direction[0] === 0 && direction[1] === 0) {
    return { right: [1, 0, 0], up: direction[2] > 0 ? [0, 1, 0] : [0, -1, 0] };
  }
  const up = unit(sub([0, 0, 1], scale(normal, normal[2])));
  return { right: cross(up, normal), up };
}

/**
 * Builds the flats of a cube `size` across. `edgeCut` is how far each edge's flat cuts into the faces beside it, and
 * `cornerCut` how far each corner's flat cuts in along the cube's edges. Corners need more than 1.5 × edgeCut to
 * show; at exactly 2 × edgeCut the faces are squares, the edges rectangles and the corners triangles, and any deeper
 * cuts into the faces.
 */
export function viewCubeFacets(size: number, edgeCut: number, cornerCut: number): Facet[] {
  const half = size / 2;
  // Each flat is the plane direction · p = limit
  const planes = cubeDirections().map((direction) => {
    const kind = kindOf(direction);
    const limit = kind === 'face' ? half : kind === 'edge' ? 2 * half - edgeCut : 3 * half - cornerCut;
    return { direction, kind, limit };
  });

  return planes.flatMap(({ direction, kind, limit }): Facet[] => {
    const centre = scale(direction, limit / dot(direction, direction));
    const { right, up } = frameOf(direction);
    const point = (x: number, y: number) => add(centre, add(scale(right, x), scale(up, y)));
    const big = size * 2;
    let polygon: Vec3[] = [point(-big, -big), point(big, -big), point(big, big), point(-big, big)];

    for (const other of planes) {
      if (other.direction === direction) continue;
      const inside = (p: Vec3) => other.limit - dot(other.direction, p);
      const clipped: Vec3[] = [];
      polygon.forEach((p, i) => {
        const q = polygon[(i + 1) % polygon.length];
        const [a, b] = [inside(p), inside(q)];
        if (a >= 0) clipped.push(p);
        if (a >= 0 !== b >= 0) clipped.push(add(p, scale(sub(q, p), a / (a - b))));
      });
      polygon = clipped;
      if (polygon.length < 3) return [];
    }

    // Drop corners that clipping left on top of each other
    const outline = polygon
      .map((p): [number, number] => [dot(sub(p, centre), right), dot(sub(p, centre), up)])
      .filter(([x, y], i, all) => {
        const [nx, ny] = all[(i + 1) % all.length];
        return Math.hypot(nx - x, ny - y) > size * 1e-6;
      });
    return outline.length >= 3 ? [{ kind, direction, centre, right, up, outline }] : [];
  });
}
