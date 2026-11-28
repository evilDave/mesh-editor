import type { BedMeshProfile, Rect } from './klipperConfig';

export interface MeshGrid extends Rect {
  /** values[row][column]; row 0 is minY, column 0 is minX */
  values: number[][];
  xCount: number;
  yCount: number;
}

export type InterpolationAlgorithm = 'lagrange' | 'bicubic';

// Klipper falls back to lagrange when bicubic doesn't have enough points to work with
export function effectiveAlgorithm(profile: BedMeshProfile): InterpolationAlgorithm {
  if (profile.algo === 'bicubic' && profile.xCount >= 4 && profile.yCount >= 4) return 'bicubic';
  return 'lagrange';
}

export function probedGrid(profile: BedMeshProfile): MeshGrid {
  return {
    values: profile.points.map((row) => [...row]),
    xCount: profile.xCount,
    yCount: profile.yCount,
    minX: profile.minX,
    maxX: profile.maxX,
    minY: profile.minY,
    maxY: profile.maxY,
  };
}

/** Port of ZMesh sampling from klippy/extras/bed_mesh.py */
export function interpolatedGrid(profile: BedMeshProfile): MeshGrid {
  const xMult = profile.xPps + 1;
  const yMult = profile.yPps + 1;
  const xCount = (profile.xCount - 1) * xMult + 1;
  const yCount = (profile.yCount - 1) * yMult + 1;

  const matrix = Array.from({ length: yCount }, (_, j) =>
    Array.from({ length: xCount }, (_, i) =>
      i % xMult || j % yMult ? 0 : profile.points[j / yMult][i / xMult],
    ),
  );

  const grid: MeshGrid = {
    values: matrix,
    xCount,
    yCount,
    minX: profile.minX,
    maxX: profile.maxX,
    minY: profile.minY,
    maxY: profile.maxY,
  };

  if (effectiveAlgorithm(profile) === 'bicubic') {
    sampleBicubic(matrix, xMult, yMult, profile.tension);
  } else {
    sampleLagrange(grid, xMult, yMult, profile.xCount, profile.yCount);
  }
  return grid;
}

function sampleLagrange(grid: MeshGrid, xMult: number, yMult: number, probedX: number, probedY: number) {
  const { values: matrix, xCount, yCount } = grid;
  const xDist = (grid.maxX - grid.minX) / (xCount - 1);
  const yDist = (grid.maxY - grid.minY) / (yCount - 1);
  const xCoord = (index: number) => grid.minX + xDist * index;
  const yCoord = (index: number) => grid.minY + yDist * index;
  const xPts = Array.from({ length: probedX }, (_, i) => xCoord(i * xMult));
  const yPts = Array.from({ length: probedY }, (_, j) => yCoord(j * yMult));

  const lagrange = (pts: number[], c: number, zAt: (i: number) => number) => {
    let total = 0;
    for (let i = 0; i < pts.length; i++) {
      let n = 1;
      let d = 1;
      for (let j = 0; j < pts.length; j++) {
        if (j === i) continue;
        n *= c - pts[j];
        d *= pts[i] - pts[j];
      }
      total += (zAt(i) * n) / d;
    }
    return total;
  };

  for (let row = 0; row < yCount; row += yMult) {
    for (let col = 0; col < xCount; col++) {
      if (col % xMult === 0) continue;
      matrix[row][col] = lagrange(xPts, xCoord(col), (i) => matrix[row][i * xMult]);
    }
  }
  for (let col = 0; col < xCount; col++) {
    for (let row = 0; row < yCount; row++) {
      if (row % yMult === 0) continue;
      matrix[row][col] = lagrange(yPts, yCoord(row), (i) => matrix[i * yMult][col]);
    }
  }
}

function controlPoints(at: (index: number) => number, pos: number, mult: number, count: number) {
  const lastPt = count - 1 - mult;
  if (pos < mult) {
    return { p: [at(0), at(0), at(mult), at(2 * mult)], t: pos / mult };
  }
  if (pos > lastPt) {
    return { p: [at(lastPt - mult), at(lastPt), at(lastPt + mult), at(lastPt + mult)], t: (pos - lastPt) / mult };
  }
  const i = Math.floor(pos / mult) * mult;
  return { p: [at(i - mult), at(i), at(i + mult), at(i + 2 * mult)], t: (pos - i) / mult };
}

function cardinalSpline([p0, p1, p2, p3]: number[], t: number, tension: number): number {
  const t2 = t * t;
  const t3 = t2 * t;
  const m1 = tension * (p2 - p0);
  const m2 = tension * (p3 - p1);
  return p1 * (2 * t3 - 3 * t2 + 1) + p2 * (-2 * t3 + 3 * t2) + m1 * (t3 - 2 * t2 + t) + m2 * (t3 - t2);
}

function sampleBicubic(matrix: number[][], xMult: number, yMult: number, tension: number) {
  const yCount = matrix.length;
  const xCount = matrix[0].length;

  for (let row = 0; row < yCount; row += yMult) {
    for (let col = 0; col < xCount; col++) {
      if (col % xMult === 0) continue;
      const { p, t } = controlPoints((i) => matrix[row][i], col, xMult, xCount);
      matrix[row][col] = cardinalSpline(p, t, tension);
    }
  }
  for (let col = 0; col < xCount; col++) {
    for (let row = 0; row < yCount; row++) {
      if (row % yMult === 0) continue;
      const { p, t } = controlPoints((j) => matrix[j][col], row, yMult, yCount);
      matrix[row][col] = cardinalSpline(p, t, tension);
    }
  }
}

export function gridX(grid: MeshGrid, column: number): number {
  return grid.xCount === 1 ? grid.minX : grid.minX + ((grid.maxX - grid.minX) * column) / (grid.xCount - 1);
}

export function gridY(grid: MeshGrid, row: number): number {
  return grid.yCount === 1 ? grid.minY : grid.minY + ((grid.maxY - grid.minY) * row) / (grid.yCount - 1);
}

export function nearestGridPoint(grid: MeshGrid, x: number, y: number) {
  const fx = (x - grid.minX) / (grid.maxX - grid.minX);
  const fy = (y - grid.minY) / (grid.maxY - grid.minY);
  const column = Math.min(grid.xCount - 1, Math.max(0, Math.round(fx * (grid.xCount - 1))));
  const row = Math.min(grid.yCount - 1, Math.max(0, Math.round(fy * (grid.yCount - 1))));
  return { column, row, x: gridX(grid, column), y: gridY(grid, row), z: grid.values[row][column] };
}
